const { getPlatformSetting, setPlatformSetting } = require('./config');
const { encrypt, decrypt } = require('./encryption');

const SECRET_KEYS = new Set([
  'smtp_pass',
  'google_client_secret',
  'github_client_secret',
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
  github_platform_redirect_uri: 'GITHUB_PLATFORM_REDIRECT_URI',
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
  github_platform_redirect_uri: '',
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
    clientSecret: (await getResolvedPlatformSetting('google_client_secret')) || '',
    redirectUri: (await getResolvedPlatformSetting('google_redirect_uri')) || ''
  };
}

async function getGithubOAuthConfig() {
  return {
    clientId: (await getResolvedPlatformSetting('github_client_id')) || '',
    clientSecret: (await getResolvedPlatformSetting('github_client_secret')) || '',
    platformRedirectUri: (await getResolvedPlatformSetting('github_platform_redirect_uri')) || ''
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

async function applyAccountSettingsPatch(body) {
  const changed = [];
  for (const key of ALLOWLIST) {
    if (body[key] === undefined) continue;
    if (isSecretKey(key) && body[key] === '********') continue;
    await setResolvedPlatformSetting(key, body[key]);
    changed.push(key);
  }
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
  getAccountSettingsPayload,
  applyAccountSettingsPatch,
  parseBool
};