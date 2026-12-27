const { isHardenedRuntime } = require('./runtime');

function resolvePublicOrigin() {
  const explicit = String(process.env.PUBLIC_ORIGIN || '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  const hardened = isHardenedRuntime();
  const port = process.env.PORT || 5000;
  if (!hardened) return `http://localhost:${port}`;
  const base = String(process.env.BASE_DOMAIN || '').trim();
  if (!base) return `http://localhost:${port}`;
  return `https://${base.replace(/^https?:\/\//i, '').replace(/\/$/, '')}`;
}

const BASE_ORIGIN = resolvePublicOrigin();

const RESERVED_SLUGS = new Set([
  'admin', 'login', 'api', 'www', 'account', 'dashboard', 'demo', 'assets', 'static',
  'favicon.ico', 'robots.txt', 'forgot-password', 'reset-password', 'verify-email',
  '_admin', 'queues', 'bigscreen'
]);

function isValidInstanceSlug(slug) {
  if (!slug || typeof slug !== 'string') return false;
  const normalized = slug.toLowerCase();
  if (normalized.length < 3 || normalized.length > 32) return false;
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(normalized) && !/^[a-z0-9]{3,32}$/.test(normalized)) {
    return false;
  }
  if (RESERVED_SLUGS.has(normalized)) return false;
  return true;
}

function getPublicOrigin() {
  return BASE_ORIGIN;
}

function getAccountOrigin() {
  return `${BASE_ORIGIN}/account`;
}

function getApiOrigin() {
  return BASE_ORIGIN;
}

function getInstanceAdminUrl(slug) {
  const normalized = String(slug || '').toLowerCase();
  return `${BASE_ORIGIN}/${normalized}/admin`;
}

function getInstancePublicPath(slug) {
  return String(slug || '').toLowerCase();
}

function buildInstanceQueueUrl(slug) {
  const path = getInstancePublicPath(slug);
  if (!path) return BASE_ORIGIN;
  return `${BASE_ORIGIN}/${path}`;
}

/** Spotify accepts HTTPS redirect URIs, or HTTP on a loopback IP literal. */
function isSpotifyLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === '[::1]';
}

function toSpotifyRedirectUri(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:') return parsed.toString();
  if (isSpotifyLoopbackHost(parsed.hostname)) return parsed.toString();
  parsed.hostname = '127.0.0.1';
  return parsed.toString();
}

async function getSpotifyAccountRedirectUri() {
  return (await getSpotifyAccountRedirect()).redirectUri;
}

/**
 * Resolve the Spotify callback. fallbackFrom is the origin that was swapped
 * for 127.0.0.1 because Spotify rejects plain HTTP on that host.
 */
async function getSpotifyAccountRedirect() {
  let raw = '';
  try {
    const { getResolvedPlatformSetting } = require('./platformSettings');
    raw =
      (await getResolvedPlatformSetting('spotify_account_redirect_uri')) ||
      process.env.SPOTIFY_ACCOUNT_REDIRECT_URI ||
      '';
  } catch {
    raw = process.env.SPOTIFY_ACCOUNT_REDIRECT_URI || '';
  }
  if (!raw) {
    raw = `${getApiOrigin()}/api/platform/account/spotify/callback`;
  }
  const redirectUri = toSpotifyRedirectUri(raw);
  let fallbackFrom = null;
  try {
    const source = new URL(raw);
    if (source.protocol === 'http:' && !isSpotifyLoopbackHost(source.hostname)) fallbackFrom = source.origin;
  } catch {
    /* invalid URLs pass through unchanged */
  }
  return { redirectUri, fallbackFrom };
}

function safeInstanceReturnTo(returnTo, instanceSlug) {
  const fallback = `/${instanceSlug}`;
  if (!returnTo || typeof returnTo !== 'string') return fallback;
  const trimmed = returnTo.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  const prefix = `/${instanceSlug}`;
  if (pathOnly !== prefix && !pathOnly.startsWith(`${prefix}/`)) return fallback;
  return trimmed;
}

function resolveSafeClientNext(next) {
  if (!next || typeof next !== 'string') return null;
  const trimmed = next.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  if (
    pathOnly.startsWith('/account') ||
    pathOnly.startsWith('/dashboard') ||
    /^\/[a-z0-9-]+\/admin(\/|$)/i.test(pathOnly) ||
    /^\/[a-z0-9-]+(\/|$)/i.test(pathOnly)
  ) {
    return trimmed;
  }
  return null;
}

function getAllowedHosts() {
  const hosts = new Set();
  try {
    const u = new URL(BASE_ORIGIN);
    hosts.add(u.hostname);
  } catch {
    /* ignore */
  }
  hosts.add('localhost');
  hosts.add('127.0.0.1');
  return hosts;
}

module.exports = {
  isValidInstanceSlug,
  getPublicOrigin,
  getAccountOrigin,
  getApiOrigin,
  getInstanceAdminUrl,
  getInstancePublicPath,
  buildInstanceQueueUrl,
  toSpotifyRedirectUri,
  getSpotifyAccountRedirectUri,
  getSpotifyAccountRedirect,
  isSpotifyLoopbackHost,
  safeInstanceReturnTo,
  resolveSafeClientNext,
  getAllowedHosts,
  RESERVED_SLUGS
};