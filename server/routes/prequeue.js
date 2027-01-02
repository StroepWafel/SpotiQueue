const express = require('express');
const crypto = require('crypto');
const { queryOne, query } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { getGuestAuthRequirements, sendAuthRequiredResponse } = require('../utils/guest-auth');
const { getTrack, parseSpotifyUrl } = require('../utils/spotify');
const { insertQueueItem, trackIdsInLocalUpcoming } = require('../utils/localQueue');
const {
  chargeQueueAttempt,
  applyCooldownAfterCharge,
  getCooldownFingerprintIds,
  invalidateQueueCache
} = require('./queue');
const { requireAdminSession } = require('../middleware/adminSession');
const {
  resolveGuestFingerprint,
  resolveGuestIdentityForRequest,
  hasGuestAccessForRequest
} = require('../utils/guestFingerprint');
const { denyIfGuestNotAllowlisted, isRequireUsernameEffective } = require('../utils/guestWhitelist');
const { getEffectiveConfigValue } = require('../utils/effectiveConfig');
const {
  isWhitelistEnabled,
  isAllowed,
  rejectIfTrackBanned,
  normalizeSpotifyTrackId
} = require('../utils/songLists');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

router.post('/submit', async (req, res) => {
  const instanceId = req.instanceId;
  const instance = req.instance;

  if ((await getEffectiveConfigValue(instanceId, 'queueing_enabled')) === 'false') {
    logger.warn('prequeue_submit_denied', { ...logger.requestFields(req), reason: 'queueing_disabled' });
    return res.status(503).json({ error: 'Queueing is currently disabled.' });
  }

  if ((await getConfig(instanceId, 'prequeue_enabled')) !== 'true') {
    logger.warn('prequeue_submit_denied', { ...logger.requestFields(req), reason: 'prequeue_disabled' });
    return res.status(503).json({ error: 'Prequeue is currently disabled.' });
  }

  const fingerprintId = resolveGuestFingerprint(req);
  let trackId = normalizeSpotifyTrackId(req.body.track_id);
  if (!fingerprintId) return res.status(400).json({ error: 'Missing fingerprint' });

  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId]
  );
  if (!fingerprint) return res.status(400).json({ error: 'Could not fingerprint your device.' });

  const guestIdentity = await resolveGuestIdentityForRequest(req, instanceId);
  const authReq = await getGuestAuthRequirements(instanceId, fingerprint, guestIdentity);
  const access = await hasGuestAccessForRequest(req, instanceId, authReq);
  if (!access.allowed) {
    const sent = sendAuthRequiredResponse(res, authReq);
    if (sent) return sent;
    return res.status(401).json({ error: 'Guest authentication required.' });
  }

  if (await denyIfGuestNotAllowlisted(res, req, instanceId, fingerprint, guestIdentity)) {
    return;
  }

  if ((await isRequireUsernameEffective(instanceId)) && !fingerprint.username) {
    return res.status(400).json({ error: 'Username is required.' });
  }

  if (!trackId && req.body.track_url) {
    trackId = normalizeSpotifyTrackId(parseSpotifyUrl(req.body.track_url));
    if (!trackId) return res.status(400).json({ error: 'Invalid Spotify URL.' });
  }
  if (!trackId) return res.status(400).json({ error: 'Missing track ID or URL' });

  if ((await isWhitelistEnabled(instanceId)) && !(await isAllowed(instanceId, trackId))) {
    return res.status(403).json({
      error: 'This song is not on the whitelist. Ask the host to whitelist it.',
      code: 'not_whitelisted'
    });
  }

  const banReject = await rejectIfTrackBanned(instanceId, trackId);
  if (banReject) {
    return res.status(403).json(banReject);
  }

  try {
    const trackInfo = await getTrack(instance, trackId);
    const banAfterResolve = await rejectIfTrackBanned(instanceId, trackInfo.id);
    if (banAfterResolve) {
      return res.status(403).json(banAfterResolve);
    }
    const maxDuration = parseInt(await getConfig(instanceId, 'max_song_duration') || '0', 10);
    if (maxDuration > 0 && trackInfo.duration_ms > maxDuration * 1000) {
      return res.status(403).json({ error: 'Song is too long.' });
    }

    try {
      const localIds = await trackIdsInLocalUpcoming(instanceId);
      if (localIds.has(trackId)) {
        return res.status(409).json({ error: 'This song is already in the queue.' });
      }
    } catch {
      // ignore
    }

    const existingPending = await queryOne(
      `SELECT * FROM prequeue WHERE instance_id = $1 AND track_id = $2 AND status = 'pending'`,
      [instanceId, trackId]
    );
    if (existingPending) return res.status(409).json({ error: 'This song is already pending approval.' });

    const prequeueId = crypto.randomBytes(8).toString('hex');
    const now = Math.floor(Date.now() / 1000);
    await query(
      `INSERT INTO prequeue (id, instance_id, fingerprint_id, track_id, track_name, artist_name, album_art, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)`,
      [prequeueId, instanceId, fingerprintId, trackId, trackInfo.name, trackInfo.artists, trackInfo.album_art, now]
    );

    logger.info('prequeue_submitted', {
      ...logger.requestFields(req),
      instanceId,
      prequeueId,
      trackId,
      fingerprintId
    });

    res.json({ success: true, prequeue_id: prequeueId, message: 'Track submitted for approval' });
  } catch (error) {
    logger.error('prequeue_submit_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to submit track' });
  }
});

router.post('/approve/:prequeueId', requireAdminSession, async (req, res) => {
  const { prequeueId } = req.params;
  const instanceId = req.instanceId;
  const instance = req.instance;

  try {
    const prequeue = await queryOne(
      'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId]
    );
    if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
    if (prequeue.status !== 'pending') return res.status(400).json({ error: 'Track already processed' });

    if ((await isWhitelistEnabled(instanceId)) && !(await isAllowed(instanceId, prequeue.track_id))) {
      return res.status(403).json({
        error: 'This song is not on the allowed list. Add it to the allowlist first.',
        code: 'not_whitelisted'
      });
    }

    const banReject = await rejectIfTrackBanned(instanceId, prequeue.track_id);
    if (banReject) {
      return res.status(403).json(banReject);
    }

    const trackInfo = await getTrack(instance, prequeue.track_id);
    const item = await insertQueueItem(instanceId, trackInfo, prequeue.fingerprint_id);
    await query(
      `UPDATE prequeue SET status = 'approved', approved_by = $3 WHERE instance_id = $1 AND id = $2`,
      [instanceId, prequeueId, req.session.userEmail || 'owner']
    );

    const now = Math.floor(Date.now() / 1000);
    await chargeQueueAttempt(
      instanceId,
      prequeue.fingerprint_id,
      { id: prequeue.track_id, name: prequeue.track_name, artists: prequeue.artist_name },
      'success',
      now,
      null,
      item.id
    );
    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeue.fingerprint_id]
    );
    if (fingerprint) {
      await applyCooldownAfterCharge(instanceId, prequeue.fingerprint_id, fingerprint, now);
    }
    invalidateQueueCache(instanceId);

    logger.info('prequeue_approved', {
      ...logger.requestFields(req),
      instanceId,
      prequeueId,
      trackId: prequeue.track_id,
      trackName: prequeue.track_name,
      queueItemId: item.id
    });

    res.json({ success: true, message: `Approved: ${prequeue.track_name}` });
  } catch (error) {
    if (error.code === 'duplicate_active_track') {
      return res.status(409).json({ error: 'This song is already in the queue.' });
    }
    logger.error('prequeue_approve_error', {
      ...logger.requestFields(req),
      prequeueId,
      ...logger.errorFields(error)
    });
    res.status(500).json({
      error: error.message || 'Failed to approve track',
      code: 'queue_failed'
    });
  }
});

router.post('/decline/:prequeueId', requireAdminSession, async (req, res) => {
  const { prequeueId } = req.params;
  const instanceId = req.instanceId;

  try {
    const prequeue = await queryOne(
      'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId]
    );
    if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
    if (prequeue.status !== 'pending') return res.status(400).json({ error: 'Track already processed' });

    await query(
      `UPDATE prequeue SET status = 'declined', approved_by = $3 WHERE instance_id = $1 AND id = $2`,
      [instanceId, prequeueId, req.session.userEmail || 'owner']
    );

    const now = Math.floor(Date.now() / 1000);
    await chargeQueueAttempt(
      instanceId,
      prequeue.fingerprint_id,
      { id: prequeue.track_id, name: prequeue.track_name, artists: prequeue.artist_name },
      'prequeue_declined',
      now
    );
    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeue.fingerprint_id]
    );
    if (fingerprint) {
      await applyCooldownAfterCharge(instanceId, prequeue.fingerprint_id, fingerprint, now);
    }

    logger.info('prequeue_declined', {
      ...logger.requestFields(req),
      instanceId,
      prequeueId,
      trackId: prequeue.track_id,
      trackName: prequeue.track_name
    });
    res.json({ success: true, message: `Declined: ${prequeue.track_name}` });
  } catch (error) {
    logger.error('prequeue_decline_error', { ...logger.requestFields(req), prequeueId, ...logger.errorFields(error) });
    res.status(500).json({ error: error.message || 'Failed to decline track' });
  }
});

router.get('/pending', requireAdminSession, async (req, res) => {
  try {
    const { loadFingerprintMap, guestFieldsForFingerprint } = require('../utils/guestModeration');
    const result = await query(
      `SELECT * FROM prequeue WHERE instance_id = $1 AND status = 'pending' ORDER BY created_at DESC`,
      [req.instanceId]
    );
    const fingerprintMap = await loadFingerprintMap(
      req.instanceId,
      result.rows.map((row) => row.fingerprint_id)
    );
    const pending = result.rows.map((row) => ({
      ...row,
      ...guestFieldsForFingerprint(fingerprintMap, row.fingerprint_id)
    }));
    res.json({ pending });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get pending requests' });
  }
});

router.post('/:prequeueId/ban-track', requireAdminSession, async (req, res) => {
  const { prequeueId } = req.params;
  const instanceId = req.instanceId;
  const prequeue = await queryOne(
    'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
    [instanceId, prequeueId]
  );
  if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
  try {
    const { upsertManualBan } = require('../utils/songLists');
    await upsertManualBan(instanceId, {
      trackId: prequeue.track_id,
      trackName: prequeue.track_name,
      artistName: prequeue.artist_name,
      albumArt: prequeue.album_art,
      reason: 'Banned from prequeue'
    });
  } catch (error) {
    if (error.code !== '23505') throw error;
  }
  if (prequeue.status === 'pending') {
    await query(
      `UPDATE prequeue SET status = 'declined', approved_by = $3 WHERE instance_id = $1 AND id = $2`,
      [instanceId, prequeueId, req.session.userEmail || 'owner']
    );
  }
  logger.info('prequeue_ban_track', {
    ...logger.requestFields(req),
    instanceId,
    prequeueId,
    trackId: prequeue.track_id
  });
  res.json({ success: true, message: `Banned: ${prequeue.track_name}` });
});

router.post('/:prequeueId/block-device', requireAdminSession, async (req, res) => {
  const { prequeueId } = req.params;
  const instanceId = req.instanceId;
  const prequeue = await queryOne(
    'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
    [instanceId, prequeueId]
  );
  if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
  if (!prequeue.fingerprint_id) {
    return res.status(400).json({ error: 'No device on this request' });
  }
  await query(
    `UPDATE fingerprints SET status = 'blocked' WHERE instance_id = $1 AND id = $2`,
    [instanceId, prequeue.fingerprint_id]
  );
  if (prequeue.status === 'pending') {
    await query(
      `UPDATE prequeue SET status = 'declined', approved_by = $3 WHERE instance_id = $1 AND id = $2`,
      [instanceId, prequeueId, req.session.userEmail || 'owner']
    );
  }
  logger.info('prequeue_block_device', {
    ...logger.requestFields(req),
    instanceId,
    prequeueId,
    fingerprintId: prequeue.fingerprint_id
  });
  res.json({ success: true, message: 'Device blocked' });
});

router.post('/:prequeueId/force-cooldown', requireAdminSession, async (req, res) => {
  const { prequeueId } = req.params;
  const instanceId = req.instanceId;
  const prequeue = await queryOne(
    'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
    [instanceId, prequeueId]
  );
  if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
  if (!prequeue.fingerprint_id) {
    return res.status(400).json({ error: 'No device on this request' });
  }

  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, prequeue.fingerprint_id]
  );
  if (!fingerprint) return res.status(404).json({ error: 'Device not found' });

  const now = Math.floor(Date.now() / 1000);
  const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
  const cooldownExpires = now + cooldownDuration;
  const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);
  const placeholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
  await query(
    `UPDATE fingerprints SET cooldown_expires = $2
     WHERE instance_id = $1 AND id IN (${placeholders})`,
    [instanceId, cooldownExpires, ...cooldownIds]
  );

  logger.info('prequeue_force_cooldown', {
    ...logger.requestFields(req),
    instanceId,
    prequeueId,
    fingerprintId: prequeue.fingerprint_id,
    cooldownExpires
  });
  res.json({
    success: true,
    message: 'Cooldown started',
    cooldown_remaining: cooldownDuration
  });
});

module.exports = router;
