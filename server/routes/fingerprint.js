const express = require('express');
const { queryOne, query } = require('../db/pool');
const { getConfig } = require('../utils/config');
const {
  getGuestAuthRequirements,
  guestAuthPublicFields,
  guestUsernamePromptRequired
} = require('../utils/guest-auth');
const {
  resolveGuestFingerprint,
  newGuestFingerprintId,
  setGuestFingerprintCookie,
  resolveGuestIdentityForRequest,
  hasGuestAccessForRequest
} = require('../utils/guestFingerprint');
const { checkGuestWhitelistAccess, isRequireUsernameEffective, isGuestWhitelistEnabled } = require('../utils/guestWhitelist');
const { getPendingForDevice, createRequest } = require('../utils/guestWhitelistRequests');
const { normalizeGuestUsername } = require('../utils/guestUsername');
const {
  fingerprintGenerateLimiter,
  fingerprintValidateLimiter
} = require('../middleware/platformSpotifyRateLimit');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

function loadFingerprint(instanceId, fingerprintId) {
  return queryOne('SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2', [instanceId, fingerprintId]);
}

function whitelistFields(access) {
  return {
    guest_whitelist_enabled: access.whitelistEnabled,
    guest_allowlisted: !access.whitelistEnabled || access.allowed,
    guest_whitelist_blocked_reason: access.whitelistEnabled ? access.blockedReason : null
  };
}

router.post('/generate', fingerprintGenerateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req) || newGuestFingerprintId();
    res.locals.guestFingerprintId = fingerprintId;
    const usernameResult = normalizeGuestUsername(req.body?.username);
    if (!usernameResult.ok) {
      return res.status(400).json({ error: usernameResult.error });
    }
    const username = usernameResult.username;
    const requireUsername = await isRequireUsernameEffective(instanceId);
    const guestIdentity = await resolveGuestIdentityForRequest(req, instanceId);

    const existing = await loadFingerprint(instanceId, fingerprintId);
    if (!existing) {
      const now = Math.floor(Date.now() / 1000);
      await query(
        `INSERT INTO fingerprints (id, instance_id, guest_identity_id, first_seen, status, username,
           google_id, google_username, google_avatar,
           github_id, github_username, github_avatar,
           discord_id, discord_username, discord_avatar)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (instance_id, id) DO NOTHING`,
        [
          fingerprintId, instanceId, guestIdentity?.id || null, now, username,
          guestIdentity?.google_id || null, guestIdentity?.google_username || null, guestIdentity?.google_avatar || null,
          guestIdentity?.github_id || null, guestIdentity?.github_username || null, guestIdentity?.github_avatar || null,
          guestIdentity?.discord_id || null, guestIdentity?.discord_username || null, guestIdentity?.discord_avatar || null
        ]
      );
    } else {
      if (existing.status === 'blocked') {
        logger.warn('fingerprint_generate_denied', { ...logger.requestFields(req), reason: 'device_blocked', fingerprintId });
        return res.status(403).json({ error: 'Device is blocked from queueing songs.' });
      }
      if (username && !existing.username) {
        await query(
          'UPDATE fingerprints SET username = $1 WHERE instance_id = $2 AND id = $3 AND username IS NULL',
          [username, instanceId, fingerprintId]
        );
      }
    }

    setGuestFingerprintCookie(res, fingerprintId);

    const fingerprint = await loadFingerprint(instanceId, fingerprintId);
    const authReq = await getGuestAuthRequirements(instanceId, fingerprint, guestIdentity);
    const access = await hasGuestAccessForRequest(req, instanceId, authReq);
    const whitelistAccess = await checkGuestWhitelistAccess(instanceId, fingerprint, guestIdentity);

    res.json({
      ready: true,
      username: fingerprint.username,
      requires_username: guestUsernamePromptRequired(requireUsername, authReq, access.allowed, fingerprint),
      ...guestAuthPublicFields(authReq),
      guest_authenticated: access.allowed,
      ...whitelistFields(whitelistAccess),
      guest_whitelist_request_pending: whitelistAccess.whitelistEnabled && !whitelistAccess.allowed
        ? !!(await getPendingForDevice(instanceId, fingerprintId))
        : false
    });
  } catch (error) {
    logger.error('fingerprint_generate_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to generate fingerprint' });
  }
});

router.post('/validate', fingerprintValidateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'No fingerprint provided' });

    const fingerprint = await loadFingerprint(instanceId, fingerprintId);
    if (!fingerprint) return res.status(400).json({ error: 'Invalid fingerprint' });
    if (fingerprint.status === 'blocked') {
      logger.warn('fingerprint_validate_denied', { ...logger.requestFields(req), reason: 'device_blocked', fingerprintId });
      return res.status(403).json({ error: 'Device is blocked from queueing songs.' });
    }

    const now = Math.floor(Date.now() / 1000);
    const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
    if (cooldownEnabled && fingerprint.cooldown_expires && fingerprint.cooldown_expires > now) {
      logger.warn('fingerprint_validate_denied', {
        ...logger.requestFields(req),
        reason: 'cooldown_active',
        fingerprintId,
        cooldownRemaining: fingerprint.cooldown_expires - now
      });
      return res.status(429).json({
        error: 'Please wait before queueing another song!',
        cooldown_remaining: fingerprint.cooldown_expires - now
      });
    }

    const requireUsername = await isRequireUsernameEffective(instanceId);
    const guestIdentity = await resolveGuestIdentityForRequest(req, instanceId);
    const authReq = await getGuestAuthRequirements(instanceId, fingerprint, guestIdentity);
    const access = await hasGuestAccessForRequest(req, instanceId, authReq);
    if (guestUsernamePromptRequired(requireUsername, authReq, access.allowed, fingerprint)) {
      return res.status(400).json({ error: 'Username is required', requires_username: true });
    }
    const whitelistAccess = await checkGuestWhitelistAccess(instanceId, fingerprint, guestIdentity);

    res.json({
      valid: true,
      username: fingerprint.username || null,
      cooldown_remaining: 0,
      ...whitelistFields(whitelistAccess)
    });
  } catch (error) {
    logger.error('fingerprint_validate_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to validate fingerprint' });
  }
});

router.post('/whitelist-request', fingerprintValidateLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'No fingerprint provided' });
    if (!(await isGuestWhitelistEnabled(instanceId))) {
      return res.status(400).json({ error: 'Invite-only mode is not enabled for this queue.' });
    }
    const fingerprint = await loadFingerprint(instanceId, fingerprintId);
    if (!fingerprint) return res.status(400).json({ error: 'Invalid fingerprint' });

    const guestIdentity = await resolveGuestIdentityForRequest(req, instanceId);
    const access = await checkGuestWhitelistAccess(instanceId, fingerprint, guestIdentity);
    if (access.allowed) return res.status(400).json({ error: 'You already have access to this queue.' });

    const result = await createRequest(instanceId, {
      fingerprintId,
      guestIdentityId: guestIdentity?.id || fingerprint.guest_identity_id || null,
      message: req.body?.message
    });
    logger.info('guest_whitelist_request_submitted', {
      ...logger.requestFields(req),
      fingerprintId,
      requestId: result.id,
      alreadyPending: !!result.alreadyPending
    });
    res.json({
      success: true,
      pending: true,
      already_pending: !!result.alreadyPending,
      message: result.alreadyPending
        ? 'Your access request is already waiting for the host.'
        : 'Access request sent. The host can approve it from the Whitelist tab.'
    });
  } catch (error) {
    logger.error('guest_whitelist_request_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to submit access request.' });
  }
});

module.exports = router;
