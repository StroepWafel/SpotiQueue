function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function allowInsecureDev() {
  const v = String(process.env.ALLOW_INSECURE_DEV || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/**
 * Hardened runtime: secure cookies, HTTPS origins, required SESSION_SECRET / ENCRYPTION_KEY.
 */
function isHardenedRuntime() {
  if (isProduction()) return true;
  if (allowInsecureDev()) return false;
  const base = process.env.PUBLIC_ORIGIN || process.env.BASE_DOMAIN || '';
  return !!String(base).trim();
}

function assertHardenedSecrets() {
  if (!isHardenedRuntime()) return;
  const missing = [];
  if (!process.env.SESSION_SECRET || !String(process.env.SESSION_SECRET).trim()) {
    missing.push('SESSION_SECRET');
  }
  if (!process.env.ENCRYPTION_KEY || !String(process.env.ENCRYPTION_KEY).trim()) {
    missing.push('ENCRYPTION_KEY');
  }
  if (missing.length) {
    throw new Error(
      `Hardened runtime requires ${missing.join(' and ')}. ` +
        'Set them, or set ALLOW_INSECURE_DEV=1 for local insecure development.'
    );
  }
  const key = String(process.env.ENCRYPTION_KEY).trim();
  if (key.length < 32) {
    throw new Error(
      'ENCRYPTION_KEY must be at least 32 characters in hardened runtime.'
    );
  }
}

module.exports = {
  isProduction,
  isHardenedRuntime,
  allowInsecureDev,
  assertHardenedSecrets
};