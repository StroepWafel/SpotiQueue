const { getPlatformSetting, setPlatformSetting } = require('./config');
const { encrypt, decrypt } = require('./encryption');

const SECRET_KEYS = new Set([
  'smtp_pass',
  'google_client_secret',
  'github_client_secret',
  'discord_client_secret',
  'spotify_client_secret'
]);

const ENV_FALLBACK = {
  smtp_host: 'SMTP_HOST',
  smtp_port: 'SMTP_PORT',
  smtp_user: 'SMTP_USER',
  smtp_pass: 'SMTP_PASS',
  smtp_from: 'SMTP_FROM',
  google_client_id: 'GOOGLE_CLIENT_ID',
  google_client_secret: 'GOOGLE_CLIENT_SECRET',
  google_redirect_uri: 'GOOGLE_REDIRECT_URI',
  github_client_id: 'GITHUB_CLIENT_ID',
  github_client_secret: 'GITHUB_CLIENT_SECRET',
  github_redirect_uri: 'GITHUB_REDIRECT_URI',
  discord_client_id: 'DISCORD_CLIENT_ID',
  discord_client_secret: 'DISCORD_CLIENT_SECRET',
  discord_redirect_uri: 'DISCORD_REDIRECT_URI',
  spotify_account_redirect_uri: 'SPOTIFY_ACCOUNT_REDIRECT_URI',
  spotify_require_byo: 'SPOTIFY_REQUIRE_BYO',
  spotify_client_id: 'SPOTIFY_CLIENT_ID',
  spotify_client_secret: 'SPOTIFY_CLIENT_SECRET',
  log_level: 'LOG_LEVEL',
  session_remember_days: 'SESSION_REMEMBER_DAYS'
};

const DEFAULTS = {
  log_level: 'info',
  session_remember_days: '30',
  smtp_host: '',
  smtp_port: '587',
  smtp_user: '',
  smtp_pass: '',
  smtp_from: '',
  google_client_id: '',
  google_client_secret: '',
  google_redirect_uri: '',
  github_client_id: '',
  github_client_secret: '',
  github_redirect_uri: '',
  discord_client_id: '',
  discord_client_secret: '',
  discord_redirect_uri: '',
  spotify_account_redirect_uri: '',
  spotify_require_byo: 'true',
  spotify_client_id: '',
  spotify_client_secret: ''
};

const ALLOWLIST = Object.keys(DEFAULTS);

function isSecretKey(key) {
  return SECRET_KEYS.has(key);
}

function envFallback(key) {
  const envName = ENV_FALLBACK[key];
  if (!envName) return null;
  const v = process.env[envName];
  if (v == null || String(v).trim() === '') return null;
  return String(v);
}

async function getResolvedPlatformSetting(key) {
  if (!ALLOWLIST.includes(key)) return null;
  const raw = await getPlatformSetting(key);
  if (raw != null && raw !== '') {
    if (isSecretKey(key)) {
      try {
        const decrypted = decrypt(raw) ?? '';
        if (decrypted !== '') return decrypted;
      } catch {
        /* legacy plaintext */
      }
    } else {
      return raw;
    }
  }
  return envFallback(key) ?? DEFAULTS[key] ?? null;
}

async function setResolvedPlatformSetting(key, value) {
  if (!ALLOWLIST.includes(key)) {
    const err = new Error(`Unknown platform setting: ${key}`);
    err.status = 400;
    throw err;
  }
  let stored = value == null ? '' : String(value);
  if (isSecretKey(key)) {
    if (stored === '' || stored === '********') {
      if (stored === '********') return;
      await setPlatformSetting(key, '');
      return;
    }
    stored = encrypt(stored) || '';
  }
  await setPlatformSetting(key, stored);
}

function parseBool(v, defaultValue = false) {
  if (v == null || v === '') return defaultValue;
  const s = String(v).trim().toLowerCase();
  if (s === '1' || s === 'true' || s === 'yes') return true;
  if (s === '0' || s === 'false' || s === 'no') return false;
  return defaultValue;
}

async function isSpotifyByoRequired() {
  return parseBool(await getResolvedPlatformSetting('spotify_require_byo'), true);
}

async function getPlatformSpotifyAppCredentials() {
  const clientId = (await getResolvedPlatformSetting('spotify_client_id')) || '';
  const clientSecret = (await getResolvedPlatformSetting('spotify_client_secret')) || '';
  return { clientId: clientId.trim(), clientSecret: clientSecret.trim() };
}

async function getSmtpConfig() {
  return {
    host: (await getResolvedPlatformSetting('smtp_host')) || '',
    port: parseInt(await getResolvedPlatformSetting('smtp_port'), 10) || 587,
    user: (await getResolvedPlatformSetting('smtp_user')) || '',
    pass: (await getResolvedPlatformSetting('smtp_pass')) || '',
    from: (await getResolvedPlatformSetting('smtp_from')) || ''
  };
}

async function getGoogleOAuthConfig() {
  return {
    clientId: (await getResolvedPlatformSetting('google_client_id')) || '',
    clientSecret: (await getResolvedPlatformSetting('google_client_secret')) || ''
  };
}

async function getGithubOAuthConfig() {
  return {
    clientId: (await getResolvedPlatformSetting('github_client_id')) || '',
    clientSecret: (await getResolvedPlatformSetting('github_client_secret')) || ''
  };
}

async function getDiscordOAuthConfig() {
  return {
    clientId: (await getResolvedPlatformSetting('discord_client_id')) || '',
    clientSecret: (await getResolvedPlatformSetting('discord_client_secret')) || ''
  };
}

async function getAccountSettingsPayload() {
  const out = {};
  for (const key of ALLOWLIST) {
    if (isSecretKey(key)) {
      const val = await getResolvedPlatformSetting(key);
      out[key] = val ? '********' : '';
      out[`${key}_configured`] = !!val;
    } else {
      out[key] = await getResolvedPlatformSetting(key);
    }
  }
  return out;
}

const LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error']);
const URL_KEYS = new Set(['spotify_account_redirect_uri', 'google_redirect_uri', 'github_redirect_uri', 'discord_redirect_uri']);

function validateSetting(key, value) {
  const fail = (message) => {
    const err = new Error(message);
    err.status = 400;
    err.field = key;
    throw err;
  };
  if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    fail(`Invalid value for ${key}`);
  }
  const raw = value == null ? '' : String(value);
  const v = isSecretKey(key) ? raw : raw.trim();
  if (v.length > 2048) fail(`${key} is too long`);
  if (!v || (isSecretKey(key) && v === '********')) return v;
  if (key === 'smtp_port') {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 65535) fail('SMTP port must be between 1 and 65535');
  }
  if (key === 'session_remember_days') {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 365) fail('Remembered devices must last between 1 and 365 days');
  }
  if (key === 'log_level' && !LOG_LEVELS.has(v)) fail('Log level must be debug, info, warn, or error');
  if (URL_KEYS.has(key)) {
    let url;
    try {
      url = new URL(v);
    } catch {
      fail('Redirect URI must be an http or https URL');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') fail('Redirect URI must be an http or https URL');
    if (key !== 'spotify_account_redirect_uri') return v;
    const { isSpotifyLoopbackHost } = require('./domains');
    if (url.protocol === 'http:' && !isSpotifyLoopbackHost(url.hostname) && url.hostname !== 'localhost') {
      fail('Spotify only accepts HTTPS redirect URIs, or HTTP on 127.0.0.1');
    }
  }
  return v;
}

/** Apply stored host settings that other modules read from process.env. */
async function applyRuntimeHostSettings() {
  for (const key of ['log_level', 'session_remember_days']) {
    const stored = await getPlatformSetting(key);
    if (stored) process.env[ENV_FALLBACK[key]] = stored;
  }
}

async function applyAccountSettingsPatch(body) {
  const changed = [];
  const clean = {};
  for (const key of ALLOWLIST) {
    if (body[key] !== undefined) clean[key] = validateSetting(key, body[key]);
  }
  body = clean;
  for (const key of ALLOWLIST) {
    if (body[key] === undefined) continue;
    if (isSecretKey(key) && body[key] === '********') continue;
    await setResolvedPlatformSetting(key, body[key]);
    changed.push(key);
  }
  await applyRuntimeHostSettings();
  return changed;
}

module.exports = {
  ALLOWLIST,
  getResolvedPlatformSetting,
  setResolvedPlatformSetting,
  isSpotifyByoRequired,
  getPlatformSpotifyAppCredentials,
  getSmtpConfig,
  getGoogleOAuthConfig,
  getGithubOAuthConfig,
  getDiscordOAuthConfig,
  getAccountSettingsPayload,
  applyAccountSettingsPatch,
  applyRuntimeHostSettings,
  validateSetting,
  parseBool
};