const { verifySmtpConnection } = require('./email');
const {
  isGoogleOAuthConfigured,
  isGithubOAuthConfigured,
  isDiscordOAuthConfigured
} = require('./guest-auth');
const { getOAuthRedirectUri } = require('./oauthState');
const {
  getGoogleOAuthConfig,
  getGithubOAuthConfig,
  getDiscordOAuthConfig
} = require('./platformSettings');
const logger = require('./logger');

const PROBE_TIMEOUT_MS = Math.min(
  Math.max(parseInt(process.env.STATUS_PROBE_TIMEOUT_MS, 10) || 12_000, 3000),
  30_000
);
/** Email live probe cache (default 2 minutes). */
const PROBE_CACHE_TTL_MS = Math.min(
  Math.max(parseInt(process.env.STATUS_PROBE_TTL_MS, 10) || 120_000, 15_000),
  600_000
);
/**
 * OAuth token-endpoint probes are heavier and easy to flake (timeouts, rate limits).
 * Cache successes much longer so Uptime Kuma polls do not POST every couple of minutes.
 * Default 15 minutes; override with STATUS_OAUTH_PROBE_TTL_MS.
 */
const OAUTH_PROBE_CACHE_TTL_MS = Math.min(
  Math.max(parseInt(process.env.STATUS_OAUTH_PROBE_TTL_MS, 10) || 900_000, 60_000),
  3_600_000
);
/** Failures expire quickly so one timeout does not paint many monitor ticks red. */
const PROBE_FAILURE_CACHE_TTL_MS = Math.min(
  Math.max(parseInt(process.env.STATUS_PROBE_FAILURE_TTL_MS, 10) || 45_000, 5_000),
  300_000
);

/** Transient provider / network errors that should not stick as "down" when a recent success exists. */
const TRANSIENT_PROBE_GRACE_MS = Math.min(
  Math.max(parseInt(process.env.STATUS_PROBE_TRANSIENT_GRACE_MS, 10) || 1_800_000, 60_000),
  7_200_000
);

/** @type {Map<string, { at: number, ttlMs: number, value: object }>} */
const probeCache = new Map();
/** @type {Map<string, { at: number, value: object }>} */
const lastGoodProbe = new Map();

function resetIntegrationProbeCacheForTests() {
  probeCache.clear();
  lastGoodProbe.clear();
}

function fetchWithTimeout(url, options = {}) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
  });
}

function transientProbeError(message) {
  const err = new Error(message);
  err.transient = true;
  return err;
}

function isTransientProbeError(err) {
  if (!err) return false;
  if (err.transient === true) return true;
  const name = typeof err.name === 'string' ? err.name : '';
  const code = typeof err.code === 'string' ? err.code : '';
  const message = typeof err.message === 'string' ? err.message.toLowerCase() : '';
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'ENOTFOUND') {
    return true;
  }
  if (message.includes('timeout') || message.includes('aborted') || message.includes('fetch failed')) {
    return true;
  }
  return false;
}

function interpretGoogleTokenProbe(json) {
  const err = typeof json?.error === 'string' ? json.error : '';
  // Fake probe code: endpoint reachable when provider rejects the code, not the client.
  if (
    err === 'invalid_grant' ||
    err === 'bad_verification_code' ||
    err === 'invalid_request'
  ) {
    return { ok: true, probe: 'token_exchange' };
  }
  if (err === 'invalid_client' || err === 'unauthorized_client') {
    return { ok: false, message: 'Invalid Google OAuth client credentials' };
  }
  if (err) {
    return { ok: false, message: err };
  }
  return { ok: true };
}

function interpretGithubTokenProbe(json) {
  const err = typeof json?.error === 'string' ? json.error : '';
  if (err === 'bad_verification_code' || err === 'invalid_request') {
    return { ok: true, probe: 'token_exchange' };
  }
  if (err === 'incorrect_client_credentials') {
    return { ok: false, message: 'Invalid GitHub OAuth client credentials' };
  }
  if (err) {
    return { ok: false, message: err };
  }
  return { ok: true };
}

function interpretDiscordTokenProbe(json) {
  const err = typeof json?.error === 'string' ? json.error : '';
  // Discord often returns invalid_grant; invalid_request also means the token API answered.
  if (err === 'invalid_grant' || err === 'invalid_request') {
    return { ok: true, probe: 'token_exchange' };
  }
  if (err === 'invalid_client') {
    return { ok: false, message: 'Invalid Discord OAuth client credentials' };
  }
  if (err) {
    return { ok: false, message: err };
  }
  return { ok: true };
}

/**
 * @param {string} key
 * @param {() => Promise<object>} fn
 * @param {{ ttlMs?: number }} [opts]
 */
async function cachedProbe(key, fn, opts = {}) {
  const successTtlMs = opts.ttlMs ?? PROBE_CACHE_TTL_MS;
  const now = Date.now();
  const hit = probeCache.get(key);
  if (hit && now - hit.at < hit.ttlMs) {
    return { ...hit.value, cached: true };
  }
  try {
    const value = await fn();
    const storeTtl =
      value.ok === false && !value.skipped
        ? Math.min(PROBE_FAILURE_CACHE_TTL_MS, successTtlMs)
        : successTtlMs;
    probeCache.set(key, { at: now, value, ttlMs: storeTtl });
    if (value.ok !== false || value.skipped) {
      lastGoodProbe.set(key, { at: now, value });
    }
    return { ...value, cached: false };
  } catch (err) {
    logger.warn('integration_probe_failed', { probe: key, ...logger.errorFields(err) });

    if (isTransientProbeError(err)) {
      const good = lastGoodProbe.get(key);
      if (good && now - good.at < TRANSIENT_PROBE_GRACE_MS) {
        const stale = {
          ...good.value,
          cached: false,
          stale: true,
          message: err.message || 'Transient probe error; using last success'
        };
        // Brief negative cache so we do not hammer the provider every poll.
        probeCache.set(key, {
          at: now,
          value: { ...stale, ok: true },
          ttlMs: PROBE_FAILURE_CACHE_TTL_MS
        });
        return { ...stale, ok: true };
      }
    }

    const value = {
      ok: false,
      message: err.message || 'Probe failed'
    };
    probeCache.set(key, { at: now, value, ttlMs: PROBE_FAILURE_CACHE_TTL_MS });
    return { ...value, cached: false };
  }
}

async function probeEmail() {
  return cachedProbe('email', () => verifySmtpConnection());
}

async function probeGoogleOAuth() {
  return cachedProbe(
    'oauth_google',
    async () => {
      const configured = await isGoogleOAuthConfigured();
      if (!configured) {
        return { configured: false, ok: true, skipped: true };
      }
      const cfg = await getGoogleOAuthConfig();
      const redirectUri = await getOAuthRedirectUri('google');
      const start = Date.now();
      const body = new URLSearchParams({
        code: 'spotiqueue_status_probe',
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      });
      const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      let json = {};
      try {
        json = await res.json();
      } catch {
        json = {};
      }
      if (res.status === 429 || res.status >= 500) {
        throw transientProbeError(`Google token endpoint HTTP ${res.status}`);
      }
      const verdict = interpretGoogleTokenProbe(json);
      if (!verdict.ok) {
        return {
          configured: true,
          ok: false,
          latencyMs: Date.now() - start,
          message: verdict.message || `Google token endpoint HTTP ${res.status}`
        };
      }
      return {
        configured: true,
        ok: true,
        latencyMs: Date.now() - start,
        ...(verdict.probe ? { probe: verdict.probe } : {})
      };
    },
    { ttlMs: OAUTH_PROBE_CACHE_TTL_MS }
  );
}

async function probeGithubOAuth() {
  return cachedProbe(
    'oauth_github',
    async () => {
      const configured = await isGithubOAuthConfigured();
      if (!configured) {
        return { configured: false, ok: true, skipped: true };
      }
      const cfg = await getGithubOAuthConfig();
      const redirectUri = await getOAuthRedirectUri('github');
      const start = Date.now();
      const res = await fetchWithTimeout('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code: 'spotiqueue_status_probe',
          redirect_uri: redirectUri
        })
      });
      let json = {};
      try {
        json = await res.json();
      } catch {
        json = {};
      }
      if (res.status === 429 || res.status >= 500) {
        throw transientProbeError(`GitHub token endpoint HTTP ${res.status}`);
      }
      const verdict = interpretGithubTokenProbe(json);
      if (!verdict.ok) {
        return {
          configured: true,
          ok: false,
          latencyMs: Date.now() - start,
          message: verdict.message || `GitHub token endpoint HTTP ${res.status}`
        };
      }
      return {
        configured: true,
        ok: true,
        latencyMs: Date.now() - start,
        ...(verdict.probe ? { probe: verdict.probe } : {})
      };
    },
    { ttlMs: OAUTH_PROBE_CACHE_TTL_MS }
  );
}

async function probeDiscordOAuth() {
  return cachedProbe(
    'oauth_discord',
    async () => {
      const configured = await isDiscordOAuthConfigured();
      if (!configured) {
        return { configured: false, ok: true, skipped: true };
      }
      const cfg = await getDiscordOAuthConfig();
      const redirectUri = await getOAuthRedirectUri('discord');
      const start = Date.now();
      const body = new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'authorization_code',
        code: 'spotiqueue_status_probe',
        redirect_uri: redirectUri
      });
      const res = await fetchWithTimeout('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      let json = {};
      try {
        json = await res.json();
      } catch {
        json = {};
      }
      if (res.status === 429 || res.status >= 500) {
        throw transientProbeError(`Discord token endpoint HTTP ${res.status}`);
      }
      const verdict = interpretDiscordTokenProbe(json);
      if (!verdict.ok) {
        return {
          configured: true,
          ok: false,
          latencyMs: Date.now() - start,
          message: verdict.message || `Discord token endpoint HTTP ${res.status}`
        };
      }
      return {
        configured: true,
        ok: true,
        latencyMs: Date.now() - start,
        ...(verdict.probe ? { probe: verdict.probe } : {})
      };
    },
    { ttlMs: OAUTH_PROBE_CACHE_TTL_MS }
  );
}

async function probeAllIntegrations() {
  const [email, oauth_google, oauth_github, oauth_discord] = await Promise.all([
    probeEmail(),
    probeGoogleOAuth(),
    probeGithubOAuth(),
    probeDiscordOAuth()
  ]);
  return { email, oauth_google, oauth_github, oauth_discord };
}

module.exports = {
  PROBE_CACHE_TTL_MS,
  OAUTH_PROBE_CACHE_TTL_MS,
  PROBE_FAILURE_CACHE_TTL_MS,
  PROBE_TIMEOUT_MS,
  probeAllIntegrations,
  resetIntegrationProbeCacheForTests,
  interpretGoogleTokenProbe,
  interpretGithubTokenProbe,
  interpretDiscordTokenProbe,
  isTransientProbeError
};
