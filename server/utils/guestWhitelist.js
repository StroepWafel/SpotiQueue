const { queryOne } = require('../db/pool');
const { getConfig } = require('./config');

async function isGuestWhitelistEnabled(instanceId) {
  return (await getConfig(instanceId, 'guest_whitelist_enabled')) === 'true';
}

async function isFingerprintAllowlisted(instanceId, fingerprint) {
  if (!fingerprint) return false;
  const checks = [
    { kind: 'fingerprint', value: fingerprint.id },
    { kind: 'github_id', value: fingerprint.github_id },
    { kind: 'google_id', value: fingerprint.google_id },
    { kind: 'guest_username', value: fingerprint.guest_local_username }
  ].filter((c) => c.value);

  for (const { kind, value } of checks) {
    const row = await queryOne(
      'SELECT 1 AS ok FROM guest_allowlist WHERE instance_id = $1 AND kind = $2 AND value = $3',
      [instanceId, kind, String(value)]
    );
    if (row) return true;
  }
  return false;
}

async function assertGuestAllowlist(instanceId, fingerprint) {
  if (!(await isGuestWhitelistEnabled(instanceId))) {
    return { ok: true };
  }
  const allowed = await isFingerprintAllowlisted(instanceId, fingerprint);
  if (allowed) return { ok: true };
  return {
    ok: false,
    error: 'This queue is invite-only. Your device is not on the allow list.',
    guest_whitelist_blocked: true
  };
}

module.exports = {
  isGuestWhitelistEnabled,
  isFingerprintAllowlisted,
  assertGuestAllowlist
};