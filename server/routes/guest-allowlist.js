const express = require('express');
const { query, queryOne } = require('../db/pool');
const { getAllConfig } = require('../utils/config');
const { normalizeEmail, isValidEmailFormat } = require('../utils/email');
const { readString } = require('../utils/routeHandler');
const { isUuid } = require('./queue');
const logger = require('../utils/logger');
const {
  GUEST_AUTH_CONFIG_KEYS,
  parseGuestAuthMode,
  guestAuthModeUsesOAuth
} = require('../../shared/guestAuthModes.cjs');
const {
  isGuestWhitelistEnabled,
  resolveGuestVerifiedEmail,
  oauthIdsFromGuestIdentity,
  buildGuestAllowlistSnapshot,
  loadGuestIdentityById,
  insertGuestAllowlistEntry
} = require('../utils/guestWhitelist');

const router = express.Router({ mergeParams: true });

function formatDeviceDisplayId(id) {
  const raw = String(id || '');
  if (raw.length <= 16) return raw;
  return `${raw.slice(0, 16)}…`;
}

const GUEST_WHITELIST_LIST_SQL_FULL = `
  SELECT w.id, w.fingerprint_id, w.guest_identity_id, w.allowed_email, w.note, w.created_at,
         w.allowed_google_id, w.allowed_github_id, w.allowed_discord_id,
         f.username AS fingerprint_username,
         gi.google_username, gi.github_username, gi.discord_username, gi.verified_email
  FROM guest_whitelist w
  LEFT JOIN fingerprints f
    ON f.instance_id = w.instance_id AND f.id = w.fingerprint_id
  LEFT JOIN LATERAL (
    SELECT g.google_username, g.github_username, g.discord_username, g.verified_email
    FROM guest_identities g
    WHERE g.id = w.guest_identity_id
      OR (w.guest_identity_id IS NULL AND (
        g.google_id = w.allowed_google_id OR g.github_id = w.allowed_github_id OR g.discord_id = w.allowed_discord_id
      ))
    LIMIT 1
  ) gi ON TRUE
  WHERE w.instance_id = $1
  ORDER BY w.created_at DESC`;

function providerAccount(row) {
  if (row.allowed_github_id) return `GitHub ID ${row.allowed_github_id}`;
  if (row.allowed_google_id) return `Google ID ${row.allowed_google_id}`;
  if (row.allowed_discord_id) return `Discord ID ${row.allowed_discord_id}`;
  return null;
}

function mapGuestWhitelistRow(row) {
  const fingerprint = row.fingerprint_username ? { username: row.fingerprint_username } : null;
  const guestIdentity = {
    verified_email: row.verified_email,
    google_username: row.google_username,
    github_username: row.github_username,
    discord_username: row.discord_username
  };
  const verifiedEmail = resolveGuestVerifiedEmail(fingerprint, guestIdentity);
  return {
    ...row,
    allowed_email: row.allowed_email || null,
    provider_account: providerAccount(row),
    display_id: row.fingerprint_id ? formatDeviceDisplayId(row.fingerprint_id) : null,
    label:
      row.allowed_email ||
      verifiedEmail ||
      row.fingerprint_username ||
      row.google_username ||
      row.github_username ||
      row.discord_username ||
      (row.fingerprint_id ? formatDeviceDisplayId(row.fingerprint_id) : providerAccount(row) || 'Guest')
  };
}

async function resolveGuestAllowlistInsertFields(instanceId, { fingerprintId, guestIdentityId, allowedEmail }) {
  if (fingerprintId) {
    const snapshot = await buildGuestAllowlistSnapshot(instanceId, fingerprintId, guestIdentityId);
    if (!snapshot) return null;
    if (allowedEmail) snapshot.allowed_email = allowedEmail;
    return snapshot;
  }
  if (guestIdentityId) {
    const identity = await loadGuestIdentityById(guestIdentityId);
    if (!identity) return null;
    const email = allowedEmail || resolveGuestVerifiedEmail(null, identity);
    const oauthIds = oauthIdsFromGuestIdentity(identity);
    return {
      fingerprint_id: null,
      guest_identity_id: guestIdentityId,
      allowed_email: email,
      ...oauthIds
    };
  }
  if (allowedEmail) {
    return {
      fingerprint_id: null,
      guest_identity_id: null,
      allowed_email: allowedEmail,
      ...oauthIdsFromGuestIdentity(null)
    };
  }
  return null;
}

async function listGuestWhitelistEntries(instanceId) {
  const result = await query(GUEST_WHITELIST_LIST_SQL_FULL, [instanceId]);
  return result.rows.map(mapGuestWhitelistRow);
}

async function instanceRequiresGuestOAuth(instanceId) {
  const config = await getAllConfig(instanceId);
  return GUEST_AUTH_CONFIG_KEYS.some((key) =>
    guestAuthModeUsesOAuth(parseGuestAuthMode(config[key]))
  );
}

router.get('/guest-whitelist', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    res.json({
      enabled: await isGuestWhitelistEnabled(instanceId),
      oauth_required: await instanceRequiresGuestOAuth(instanceId),
      entries: await listGuestWhitelistEntries(instanceId)
    });
  } catch (error) {
    logger.error('guest_whitelist_list_error', {
      ...logger.requestFields(req),
      ...logger.errorFields(error)
    });
    res.status(500).json({ error: 'Failed to load guest allowlist.' });
  }
});

router.post('/guest-whitelist', async (req, res) => {
  const instanceId = req.instanceId;
  const fingerprintId = readString(req.body?.fingerprint_id, 128).trim() || null;
  let guestIdentityId = readString(req.body?.guest_identity_id, 64).trim() || null;
  const note = readString(req.body?.note, 4096).trim().slice(0, 200) || null;
  const rawEmail = readString(req.body?.email, 1024).trim();
  const allowedEmail = rawEmail ? normalizeEmail(rawEmail) : null;

  if (allowedEmail && !isValidEmailFormat(allowedEmail)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  if (allowedEmail && !(await instanceRequiresGuestOAuth(instanceId))) {
    return res.status(400).json({
      error: 'Email allowlist entries require guest sign-in (Google, GitHub, or Discord) to be enabled.'
    });
  }

  if (fingerprintId) {
    const device = await queryOne(
      'SELECT id, guest_identity_id FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!device) return res.status(404).json({ error: 'Device not found' });
    if (!guestIdentityId && device.guest_identity_id) {
      guestIdentityId = device.guest_identity_id;
    }
  }

  if (!fingerprintId && !guestIdentityId && !allowedEmail) {
    return res.status(400).json({ error: 'fingerprint_id, guest_identity_id, or email is required' });
  }

  if (guestIdentityId) {
    const identity = isUuid(guestIdentityId) && await queryOne('SELECT id FROM guest_identities WHERE id = $1', [guestIdentityId]);
    if (!identity) return res.status(404).json({ error: 'Guest identity not found' });
  }

  const insertFields = await resolveGuestAllowlistInsertFields(instanceId, {
    fingerprintId,
    guestIdentityId,
    allowedEmail
  });
  if (!insertFields) {
    return res.status(400).json({ error: 'Could not build allowlist entry.' });
  }

  try {
    await insertGuestAllowlistEntry(instanceId, insertFields, note);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Guest is already on the allowlist.' });
    }
    throw error;
  }

  logger.info('instance_guest_allowlisted', {
    ...logger.requestFields(req),
    fingerprintId,
    guestIdentityId,
    allowedEmail
  });
  res.json({
    success: true,
    message: 'Guest added to allowlist',
    entries: await listGuestWhitelistEntries(instanceId)
  });
});

router.post('/devices/:id/allowlist', async (req, res) => {
  const instanceId = req.instanceId;
  const device = await queryOne(
    'SELECT id, guest_identity_id FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, req.params.id]
  );
  if (!device) return res.status(404).json({ error: 'Device not found' });

  const insertFields = await buildGuestAllowlistSnapshot(instanceId, device.id, device.guest_identity_id);
  if (!insertFields) return res.status(404).json({ error: 'Device not found' });

  try {
    await insertGuestAllowlistEntry(instanceId, insertFields, null);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Device is already on the allowlist.' });
    }
    throw error;
  }

  logger.info('instance_device_allowlisted', {
    ...logger.requestFields(req),
    deviceId: device.id
  });
  res.json({
    success: true,
    message: 'Device added to allowlist',
    entries: await listGuestWhitelistEntries(instanceId)
  });
});

router.delete('/guest-whitelist/:id', async (req, res) => {
  const result = isUuid(req.params.id) && await query(
    'DELETE FROM guest_whitelist WHERE instance_id = $1 AND id = $2 RETURNING id',
    [req.instanceId, req.params.id]
  );
  if (!result || result.rowCount === 0) {
    return res.status(404).json({ error: 'Allowlist entry not found' });
  }

  logger.info('instance_guest_allowlist_removed', {
    ...logger.requestFields(req),
    entryId: req.params.id
  });
  res.json({
    success: true,
    message: 'Guest removed from allowlist',
    entries: await listGuestWhitelistEntries(req.instanceId)
  });
});

router.delete('/devices/:id/allowlist', async (req, res) => {
  const result = await query(
    'DELETE FROM guest_whitelist WHERE instance_id = $1 AND fingerprint_id = $2 RETURNING id',
    [req.instanceId, req.params.id]
  );
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Device is not on the allowlist.' });
  }

  logger.info('instance_device_allowlist_removed', {
    ...logger.requestFields(req),
    deviceId: req.params.id
  });
  res.json({
    success: true,
    message: 'Device removed from allowlist',
    entries: await listGuestWhitelistEntries(req.instanceId)
  });
});

router.get('/guest-whitelist/requests', async (req, res) => {
  try {
    const { listRequests } = require('../utils/guestWhitelistRequests');
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'pending';
    res.json({ requests: await listRequests(req.instanceId, status) });
  } catch (error) {
    logger.error('guest_whitelist_requests_list_error', {
      ...logger.requestFields(req),
      ...logger.errorFields(error)
    });
    res.status(500).json({ error: 'Failed to load access requests.' });
  }
});

router.post('/guest-whitelist/requests/:id/approve', async (req, res) => {
  const { resolveRequest } = require('../utils/guestWhitelistRequests');
  const instanceId = req.instanceId;
  const resolved = await resolveRequest(instanceId, req.params.id, 'approved');
  if (!resolved) {
    return res.status(404).json({ error: 'Pending request not found.' });
  }

  const device = await queryOne(
    'SELECT id, guest_identity_id FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, resolved.fingerprint_id]
  );
  if (!device) {
    return res.status(404).json({ error: 'Device not found.' });
  }

  const insertFields = await buildGuestAllowlistSnapshot(
    instanceId,
    device.id,
    device.guest_identity_id || resolved.guest_identity_id || null
  );
  if (insertFields) {
    try {
      await insertGuestAllowlistEntry(instanceId, insertFields, null);
    } catch (error) {
      if (error.code !== '23505') throw error;
    }
  }

  logger.info('guest_whitelist_request_approved', {
    ...logger.requestFields(req),
    requestId: req.params.id,
    fingerprintId: resolved.fingerprint_id
  });
  res.json({
    success: true,
    entries: await listGuestWhitelistEntries(instanceId),
    requests: await require('../utils/guestWhitelistRequests').listRequests(instanceId, 'pending')
  });
});

router.post('/guest-whitelist/requests/:id/deny', async (req, res) => {
  const { resolveRequest, listRequests } = require('../utils/guestWhitelistRequests');
  const resolved = await resolveRequest(req.instanceId, req.params.id, 'denied');
  if (!resolved) {
    return res.status(404).json({ error: 'Pending request not found.' });
  }

  logger.info('guest_whitelist_request_denied', {
    ...logger.requestFields(req),
    requestId: req.params.id
  });
  res.json({
    success: true,
    requests: await listRequests(req.instanceId, 'pending')
  });
});

module.exports = router;
