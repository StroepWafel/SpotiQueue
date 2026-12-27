const { spawn } = require('child_process');
const crypto = require('crypto');
const { getPlatformSetting, setPlatformSetting } = require('./config');
const logger = require('./logger');
const { encrypt, decrypt } = require('./encryption');

const ENC_PREFIX = 'enc:v1:';

const TOGGLE_KEYS = {
  uiUpdateEnabled: 'oss_ui_update_enabled',
  autoUpdateEnabled: 'oss_auto_update_enabled',
  trackMainEnabled: 'oss_track_main_enabled',
  webhookSecret: 'oss_update_webhook_secret'
};

async function getOssUpdateSettings() {
  const [ui, auto, track, secret] = await Promise.all([
    getPlatformSetting(TOGGLE_KEYS.uiUpdateEnabled),
    getPlatformSetting(TOGGLE_KEYS.autoUpdateEnabled),
    getPlatformSetting(TOGGLE_KEYS.trackMainEnabled),
    getPlatformSetting(TOGGLE_KEYS.webhookSecret)
  ]);
  return {
    uiUpdateEnabled: ui === 'true' || process.env.OSS_UI_UPDATE_ENABLED === 'true',
    autoUpdateEnabled: auto === 'true' || process.env.OSS_AUTO_UPDATE_ENABLED === 'true',
    trackMainEnabled: track === 'true' || process.env.OSS_TRACK_MAIN_ENABLED === 'true',
    webhookSecretConfigured: !!(secret || process.env.OSS_UPDATE_WEBHOOK_SECRET)
  };
}

async function applyOssUpdateSettings(patch) {
  const changed = [];
  if (patch.uiUpdateEnabled != null) {
    await setPlatformSetting(TOGGLE_KEYS.uiUpdateEnabled, patch.uiUpdateEnabled ? 'true' : 'false');
    changed.push('uiUpdateEnabled');
  }
  if (patch.autoUpdateEnabled != null) {
    await setPlatformSetting(TOGGLE_KEYS.autoUpdateEnabled, patch.autoUpdateEnabled ? 'true' : 'false');
    changed.push('autoUpdateEnabled');
  }
  if (patch.trackMainEnabled != null) {
    await setPlatformSetting(TOGGLE_KEYS.trackMainEnabled, patch.trackMainEnabled ? 'true' : 'false');
    changed.push('trackMainEnabled');
  }
  if (patch.webhookSecret != null) {
    const v = String(patch.webhookSecret).trim();
    if (v && v !== '********') {
      await setPlatformSetting(TOGGLE_KEYS.webhookSecret, ENC_PREFIX + encrypt(v));
      changed.push('webhookSecret');
    }
  }
  return changed;
}

/** Stored webhook secret, or the env fallback. Plaintext values from older installs still work. */
async function getWebhookSecret() {
  const stored = await getPlatformSetting(TOGGLE_KEYS.webhookSecret);
  if (stored && stored.startsWith(ENC_PREFIX)) {
    try {
      return decrypt(stored.slice(ENC_PREFIX.length));
    } catch (err) {
      logger.warn('oss_update_webhook_secret_unreadable', logger.errorFields(err));
    }
  } else if (stored) {
    return stored;
  }
  return process.env.OSS_UPDATE_WEBHOOK_SECRET || '';
}

function resolveUpdateScript() {
  return process.env.OSS_UPDATE_SCRIPT || '';
}

function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const sig = String(signatureHeader);
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

function runUpdateScript(trigger) {
  const script = resolveUpdateScript();
  if (!script) {
    const err = new Error('OSS_UPDATE_SCRIPT is not configured on this host');
    err.status = 503;
    throw err;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(script, [], {
      shell: true,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, OSS_UPDATE_TRIGGER: trigger }
    });
    child.unref();
    child.on('error', reject);
    logger.info('oss_update_script_started', { trigger, script });
    resolve({ started: true, pid: child.pid });
  });
}

module.exports = {
  getOssUpdateSettings,
  applyOssUpdateSettings,
  getWebhookSecret,
  resolveUpdateScript,
  verifyWebhookSignature,
  runUpdateScript,
  TOGGLE_KEYS
};