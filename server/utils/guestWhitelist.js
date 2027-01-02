const { queryOne, query } = require('../db/pool');
const { getEffectiveConfigValue } = require('./effectiveConfig');
const { normalizeEmail, isValidEmailFormat } = require('./email');

async function isGuestWhitelistEnabled(instanceId) {
  return (await getEffectiveConfigValue(instanceId, 'guest_whitelist_enabled')) === 'true';
}

async function isRequireUsernameEffective(instanceId) {
  if (await isGuestWhitelistEnabled(instanceId)) return true;
  return (await getEffectiveConfigValue(instanceId, 'require_username')) === 'true';
}

/**
 * Resolve a guest's verified email from identity / fingerprint fields.
 * @returns {string|null}
 */
function resolveGuestVerifiedEmail(fingerprint, guestIdentity) {
  const fromIdentity = guestIdentity?.verified_email;
  if (fromIdentity && isValidEmailFormat(fromIdentity)) {
    return normalizeEmail(fromIdentity);
  }
  const googleUsername = guestIdentity?.google_username;
  if (googleUsername && isValidEmailFormat(googleUsername)) {
    return normalizeEmail(googleUsername);
  }
  // Note: fingerprint.username is self-declared and must never satisfy an email
  // allowlist on its own; only identity-verified emails count here.
  return null;
}

function oauthIdsFromGuestIdentity(guestIdentity) {
  if (!guestIdentity) {
    return {
      allowed_google_id: null,
      allowed_github_id: null,
      allowed_discord_id: null
    };
  }
  return {
    allowed_google_id: guestIdentity.google_id ? String(guestIdentity.google_id) : null,
    allowed_github_id: guestIdentity.github_id ? String(guestIdentity.github_id) : null,
    allowed_discord_id: guestIdentity.discord_id ? String(guestIdentity.discord_id) : null
  };
}

/**
 * Build allowlist columns from a device row and optional identity override.
 * @returns {Promise<object|null>}
 */
async function buildGuestAllowlistSnapshot(instanceId, fingerprintId, guestIdentityIdOverride) {
  if (!fingerprintId) return null;

  const row = await queryOne(
    `SELECT f.id AS fingerprint_id, f.guest_identity_id, f.username AS fingerprint_username,
            gi.id AS gi_id, gi.google_id, gi.github_id, gi.discord_id,
            gi.verified_email, gi.google_username, gi.github_username, gi.discord_username
     FROM fingerprints f
     LEFT JOIN guest_identities gi ON gi.id = f.guest_identity_id
     WHERE f.instance_id = $1 AND f.id = $2`,
    [instanceId, fingerprintId]
  );
  if (!row) return null;

  const guestIdentityId = guestIdentityIdOverride || row.guest_identity_id || null;
  let guestIdentity = null;
  if (guestIdentityId) {
    if (row.gi_id && row.gi_id === guestIdentityId) {
      guestIdentity = {
        id: row.gi_id,
        google_id: row.google_id,
        github_id: row.github_id,
        discord_id: row.discord_id,
        verified_email: row.verified_email,
        google_username: row.google_username,
        github_username: row.github_username,
        discord_username: row.discord_username
      };
    } else {
      guestIdentity = await queryOne(
        `SELECT id, google_id, github_id, discord_id, verified_email,
                google_username, github_username, discord_username
         FROM guest_identities WHERE id = $1`,
        [guestIdentityId]
      );
    }
  }

  const fingerprint = { id: row.fingerprint_id, username: row.fingerprint_username };
  const allowedEmail = resolveGuestVerifiedEmail(fingerprint, guestIdentity);
  const oauthIds = oauthIdsFromGuestIdentity(guestIdentity);

  return {
    fingerprint_id: row.fingerprint_id,
    guest_identity_id: guestIdentityId,
    allowed_email: allowedEmail,
    ...oauthIds
  };
}

async function loadGuestIdentityById(guestIdentityId) {
  if (!guestIdentityId) return null;
  return queryOne(
    `SELECT id, google_id, github_id, discord_id, verified_email,
            google_username, github_username, discord_username
     FROM guest_identities WHERE id = $1`,
    [guestIdentityId]
  );
}

/**
 * Insert one allowlist row with fingerprint, identity, email and OAuth ids when known.
 */
async function insertGuestAllowlistEntry(instanceId, fields, note) {
  const {
    fingerprint_id = null,
    guest_identity_id = null,
    allowed_email = null,
    allowed_google_id = null,
    allowed_github_id = null,
    allowed_discord_id = null
  } = fields || {};

  await query(
    `INSERT INTO guest_whitelist (
       instance_id, fingerprint_id, guest_identity_id, allowed_email, note,
       allowed_google_id, allowed_github_id, allowed_discord_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      instanceId,
      fingerprint_id,
      guest_identity_id,
      allowed_email,
      note != null ? String(note).slice(0, 200) : null,
      allowed_google_id,
      allowed_github_id,
      allowed_discord_id
    ]
  );
}

/**
 * @returns {Promise<boolean>}
 */
async function isGuestWhitelisted(instanceId, fingerprint, guestIdentity) {
  const fingerprintId = fingerprint?.id || null;
  if (fingerprintId) {
    const byDevice = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND fingerprint_id = $2`,
      [instanceId, fingerprintId]
    );
    if (byDevice) return true;
  }

  const identityId = guestIdentity?.id || fingerprint?.guest_identity_id || null;
  if (identityId) {
    const byIdentity = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND guest_identity_id = $2`,
      [instanceId, identityId]
    );
    if (byIdentity) return true;
  }

  const email = resolveGuestVerifiedEmail(fingerprint, guestIdentity);
  if (email) {
    const byEmail = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND lower(allowed_email) = $2`,
      [instanceId, email]
    );
    if (byEmail) return true;
  }

  if (guestIdentity?.google_id) {
    const byGoogle = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND allowed_google_id = $2`,
      [instanceId, String(guestIdentity.google_id)]
    );
    if (byGoogle) return true;
  }
  if (guestIdentity?.github_id) {
    const byGithub = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND allowed_github_id = $2`,
      [instanceId, String(guestIdentity.github_id)]
    );
    if (byGithub) return true;
  }
  if (guestIdentity?.discord_id) {
    const byDiscord = await queryOne(
      `SELECT id FROM guest_whitelist
       WHERE instance_id = $1 AND allowed_discord_id = $2`,
      [instanceId, String(guestIdentity.discord_id)]
    );
    if (byDiscord) return true;
  }

  return false;
}

/**
 * Attach device / identity / OAuth ids to a pre-approved email allowlist row after OAuth.
 */
async function linkGuestEmailAllowlist(instanceId, { email, guestIdentityId, fingerprintId }) {
  const normalized = normalizeEmail(email);
  if (!normalized || !isValidEmailFormat(normalized)) return;
  if (!guestIdentityId && !fingerprintId) return;

  const identity = guestIdentityId ? await loadGuestIdentityById(guestIdentityId) : null;
  const oauthIds = oauthIdsFromGuestIdentity(identity);

  await query(
    `UPDATE guest_whitelist
     SET guest_identity_id = COALESCE(guest_identity_id, $3),
         fingerprint_id = COALESCE(fingerprint_id, $4),
         allowed_google_id = COALESCE(allowed_google_id, $5),
         allowed_github_id = COALESCE(allowed_github_id, $6),
         allowed_discord_id = COALESCE(allowed_discord_id, $7)
     WHERE instance_id = $1
       AND lower(allowed_email) = $2
       AND allowed_email IS NOT NULL`,
    [
      instanceId,
      normalized,
      guestIdentityId || null,
      fingerprintId || null,
      oauthIds.allowed_google_id,
      oauthIds.allowed_github_id,
      oauthIds.allowed_discord_id
    ]
  );
}

/**
 * @returns {Promise<{ allowed: boolean, whitelistEnabled: boolean, blockedReason: string|null }>}
 */
async function checkGuestWhitelistAccess(instanceId, fingerprint, guestIdentity) {
  if (!(await isGuestWhitelistEnabled(instanceId))) {
    return { allowed: true, whitelistEnabled: false, blockedReason: null };
  }
  const allowed = await isGuestWhitelisted(instanceId, fingerprint, guestIdentity);
  return { allowed, whitelistEnabled: true, blockedReason: allowed ? null : 'not_allowlisted' };
}

function sendGuestNotAllowlistedResponse(res) {
  return res.status(403).json({
    error: 'This queue is invite-only. Ask the host to allow your device.',
    code: 'guest_not_allowlisted'
  });
}

/**
 * Deny when invite-only mode is on and the guest is not allowlisted.
 * @returns {Promise<boolean>} true when a response was sent
 */
async function denyIfGuestNotAllowlisted(res, _req, instanceId, fingerprint, guestIdentity) {
  const access = await checkGuestWhitelistAccess(instanceId, fingerprint, guestIdentity);
  if (access.whitelistEnabled && !access.allowed) {
    sendGuestNotAllowlistedResponse(res);
    return true;
  }
  return false;
}

module.exports = {
  isGuestWhitelistEnabled,
  isRequireUsernameEffective,
  resolveGuestVerifiedEmail,
  oauthIdsFromGuestIdentity,
  buildGuestAllowlistSnapshot,
  loadGuestIdentityById,
  insertGuestAllowlistEntry,
  isGuestWhitelisted,
  linkGuestEmailAllowlist,
  checkGuestWhitelistAccess,
  sendGuestNotAllowlistedResponse,
  denyIfGuestNotAllowlisted
};
