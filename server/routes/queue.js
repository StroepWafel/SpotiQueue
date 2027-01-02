const express = require('express');
const { queryOne, query } = require('../db/pool');
const { getConfig } = require('../utils/config');
const {
  searchTracks,
  getTrack,
  parseSpotifyUrl,
  getSpotifySetupState
} = require('../utils/spotify');
const { spotifyStateFromError, spotifyMessage, unavailableQueue } = require('../utils/spotifyAvailability');
const {
  isWhitelistEnabled,
  isAllowed,
  filterBannedFromGuestSearch,
  searchWhitelistedTracks,
  rejectIfTrackBanned,
  normalizeSpotifyTrackId
} = require('../utils/songLists');
const { getGuestAuthRequirements, sendAuthRequiredResponse } = require('../utils/guest-auth');
const {
  resolveGuestFingerprint,
  resolveGuestIdentityForRequest,
  hasGuestAccessForRequest
} = require('../utils/guestFingerprint');
const {
  denyIfGuestNotAllowlisted,
  isRequireUsernameEffective
} = require('../utils/guestWhitelist');
const {
  spotifySearchLimiter,
  spotifyMutateLimiter,
  spotifyPollLimiter,
  guestVoteLimiter,
  guestVotesPollLimiter,
  guestUndoLimiter
} = require('../middleware/platformSpotifyRateLimit');
const {
  getEffectiveSongsBeforeCooldown,
  isEffectiveVotingEnabled,
  getEffectiveConfigValue,
  getEffectiveUndoMaxSongs
} = require('../utils/effectiveConfig');
const {
  insertQueueItem,
  buildCurrentQueuePayload,
  applyViewerPersonalization,
  COOLDOWN_CHARGE_STATUSES,
  listUpcomingOrdered,
  processAllPlaybackAdvances
} = require('../utils/localQueue');
const { loadVoteCountsForInstance, loadVoteCountForQueueItem } = require('../utils/voteCounts');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

const queueCacheByInstance = new Map();
const QUEUE_CACHE_TTL = 5000;

function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function invalidateQueueCache(instanceId) {
  queueCacheByInstance.delete(instanceId);
}

async function getCooldownFingerprintIds(instanceId, fingerprint) {
  if (fingerprint.github_id) {
    const rows = await query(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND github_id = $2',
      [instanceId, fingerprint.github_id]
    );
    return rows.rows.map((r) => r.id);
  }
  if (fingerprint.google_id) {
    const rows = await query(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND google_id = $2',
      [instanceId, fingerprint.google_id]
    );
    return rows.rows.map((r) => r.id);
  }
  if (fingerprint.discord_id) {
    const rows = await query(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND discord_id = $2',
      [instanceId, fingerprint.discord_id]
    );
    return rows.rows.map((r) => r.id);
  }
  return [fingerprint.id];
}

async function applyCooldownAfterCharge(instanceId, fingerprintId, fingerprint, now) {
  const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
  const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);
  if (!cooldownEnabled || cooldownIds.length === 0) return;

  const songsBeforeCooldown = await getEffectiveSongsBeforeCooldown(instanceId);
  const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
  const cooldownWindowStart = now - cooldownDuration;
  const statusList = COOLDOWN_CHARGE_STATUSES.map((_, i) => `$${i + 3 + cooldownIds.length}`).join(',');
  const placeholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
  const recent = await queryOne(
    `SELECT COUNT(*)::int AS count FROM queue_attempts
     WHERE instance_id = $1 AND fingerprint_id IN (${placeholders})
       AND status IN (${statusList}) AND timestamp > $2`,
    [instanceId, cooldownWindowStart, ...cooldownIds, ...COOLDOWN_CHARGE_STATUSES]
  );

  if ((recent?.count || 0) >= songsBeforeCooldown) {
    const cooldownExpires = now + cooldownDuration;
    const updatePlaceholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
    await query(
      `UPDATE fingerprints SET cooldown_expires = $2
       WHERE instance_id = $1 AND id IN (${updatePlaceholders})`,
      [instanceId, cooldownExpires, ...cooldownIds]
    );
  }
}

async function chargeQueueAttempt(
  instanceId,
  fingerprintId,
  trackInfo,
  status,
  now,
  errorMessage = null,
  queueItemId = null
) {
  await query(
    `INSERT INTO queue_attempts (
       instance_id, fingerprint_id, track_id, track_name, artist_name, status, error_message, timestamp, queue_item_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      instanceId,
      fingerprintId,
      trackInfo?.id || null,
      trackInfo?.name || null,
      trackInfo?.artists || null,
      status,
      errorMessage,
      now,
      queueItemId
    ]
  );
}

async function acceptTrackToLocalQueue(req, instance, instanceId, fingerprintId, fingerprint, trackInfo, now, res) {
  let item;
  try {
    item = await insertQueueItem(instanceId, trackInfo, fingerprintId);
  } catch (err) {
    if (err.code === 'duplicate_active_track') {
      return res.status(409).json({ error: 'This song is already in the queue.' });
    }
    throw err;
  }
  await chargeQueueAttempt(instanceId, fingerprintId, trackInfo, 'success', now, null, item.id);
  await applyCooldownAfterCharge(instanceId, fingerprintId, fingerprint, now);
  invalidateQueueCache(instanceId);
  logger.info('queue_track_added', {
    ...logger.requestFields(req),
    instanceId,
    fingerprintId,
    trackId: trackInfo.id,
    trackName: trackInfo.name,
    queueItemId: item.id
  });
  res.json({
    success: true,
    pending: false,
    message: `Queued: ${trackInfo.name} - ${trackInfo.artists}`,
    track: trackInfo,
    queue_item_id: item.id
  });
}

function respondWithQueueCurrent(req, res, cachedBase) {
  const viewerFingerprintId = resolveGuestFingerprint(req);
  const payload = applyViewerPersonalization(cachedBase, viewerFingerprintId, false);
  return res.json(payload);
}

router.get('/current', spotifyPollLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const now = Date.now();
    const setup = await getSpotifySetupState(req.instance);
    if (setup !== 'ready') {
      invalidateQueueCache(instanceId);
      return res.json(unavailableQueue(setup));
    }

    const cached = queueCacheByInstance.get(instanceId);
    if (cached && cached.expiry > now) {
      return respondWithQueueCurrent(req, res, cached.data);
    }

    const basePayload = await buildCurrentQueuePayload(req.instance, {
      forSharedCache: true,
      viewerFingerprintId: null,
      includeFingerprintIds: true
    });
    queueCacheByInstance.set(instanceId, { data: basePayload, expiry: now + QUEUE_CACHE_TTL });
    return respondWithQueueCurrent(req, res, basePayload);
  } catch (error) {
    logger.error('queue_fetch_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    const cached = queueCacheByInstance.get(req.instanceId);
    if (cached) return respondWithQueueCurrent(req, res, cached.data);
    res.status(500).json({ error: 'Failed to get queue' });
  }
});

function sendSpotifyUnavailable(res, error) {
  const state = spotifyStateFromError(error);
  if (!state) return false;
  res.status(503).json({ error: spotifyMessage(state), spotify: { available: false, state } });
  return true;
}

router.post('/search', spotifySearchLimiter, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    if ((await getEffectiveConfigValue(instanceId, 'queueing_enabled')) === 'false') {
      return res.status(503).json({ error: 'Queueing is currently disabled.' });
    }

    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) {
      return res.status(400).json({ error: 'Could not fingerprint your device.' });
    }

    const guestIdentity = await resolveGuestIdentityForRequest(req, instanceId);
    const requirements = await getGuestAuthRequirements(instanceId, null, guestIdentity);
    if (requirements.instanceRequiresAuth) {
      const access = await hasGuestAccessForRequest(req, instanceId, requirements);
      if (!access.allowed) {
        return sendAuthRequiredResponse(res, requirements);
      }
    }

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (await denyIfGuestNotAllowlisted(res, req, instanceId, fingerprint, guestIdentity)) {
      return;
    }

    const searchQuery = req.body?.query;
    if (typeof searchQuery !== 'string' || !searchQuery.trim()) {
      return res.status(400).json({ error: 'Search query required' });
    }
    const whitelistOn = await isWhitelistEnabled(instanceId);
    let tracks = whitelistOn
      ? await searchWhitelistedTracks(instanceId, searchQuery, 10)
      : await searchTracks(req.instance, searchQuery, 10);
    const rawCount = tracks.length;
    if (!whitelistOn && (await getConfig(instanceId, 'ban_explicit')) === 'true') {
      tracks = tracks.filter((track) => !track.explicit);
    }
    const beforeBanFilter = tracks.length;
    tracks = await filterBannedFromGuestSearch(instanceId, tracks);
    if (rawCount > 0 && tracks.length === 0) {
      logger.info('queue_search_filtered_empty', {
        ...logger.requestFields(req),
        rawCount,
        afterExplicit: beforeBanFilter,
        whitelistScoped: whitelistOn,
        reason: whitelistOn
          ? 'banned'
          : beforeBanFilter === 0
            ? 'explicit'
            : 'banned_or_explicit'
      });
    }
    res.json({ tracks });
  } catch (error) {
    if (sendSpotifyUnavailable(res, error)) return;
    logger.error('queue_search_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(error.message.includes('authentication') ? 401 : 500).json({
      error: 'Failed to search tracks'
    });
  }
});

router.post('/add', spotifyMutateLimiter, async (req, res) => {
  const instanceId = req.instanceId;
  const instance = req.instance;

  if ((await getEffectiveConfigValue(instanceId, 'queueing_enabled')) === 'false') {
    return res.status(503).json({ error: 'Queueing is currently disabled.' });
  }

  const fingerprintId = resolveGuestFingerprint(req);
  if (!fingerprintId) {
    return res.status(400).json({ error: 'Could not fingerprint your device.' });
  }

  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId]
  );
  if (!fingerprint) {
    return res.status(400).json({ error: 'Could not fingerprint your device.' });
  }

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
    return res.status(400).json({
      error: 'Username is required. Please refresh the page and enter your username.'
    });
  }

  const now = Math.floor(Date.now() / 1000);
  if (fingerprint.status === 'blocked') {
    await chargeQueueAttempt(instanceId, fingerprintId, null, 'blocked', now, 'Device blocked');
    return res.status(403).json({ error: 'This device is blocked from queueing songs.' });
  }

  const cooldownEnabled = (await getConfig(instanceId, 'fingerprinting_enabled')) === 'true';
  const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);

  if (cooldownEnabled && cooldownIds.length > 0) {
    const placeholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
    const maxCooldown = await queryOne(
      `SELECT MAX(cooldown_expires)::bigint AS mx FROM fingerprints
       WHERE instance_id = $1 AND id IN (${placeholders}) AND cooldown_expires > $2`,
      [instanceId, now, ...cooldownIds]
    );
    if (maxCooldown?.mx) {
      return res.status(429).json({
        error: 'Please wait before queueing another song!',
        cooldown_remaining: maxCooldown.mx - now
      });
    }

    const songsBeforeCooldown = await getEffectiveSongsBeforeCooldown(instanceId);
    const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
    const statusList = COOLDOWN_CHARGE_STATUSES.map((_, i) => `$${i + 3 + cooldownIds.length}`).join(',');
    const recent = await queryOne(
      `SELECT COUNT(*)::int AS count FROM queue_attempts
       WHERE instance_id = $1 AND fingerprint_id IN (${placeholders})
         AND status IN (${statusList}) AND timestamp > $2`,
      [instanceId, now - cooldownDuration, ...cooldownIds, ...COOLDOWN_CHARGE_STATUSES]
    );
    if ((recent?.count || 0) >= songsBeforeCooldown) {
      const cooldownExpires = now + cooldownDuration;
      await query(
        `UPDATE fingerprints SET cooldown_expires = $2 WHERE instance_id = $1 AND id IN (${placeholders})`,
        [instanceId, cooldownExpires, ...cooldownIds]
      );
      return res.status(429).json({
        error: `You've reached the limit of ${songsBeforeCooldown} song${songsBeforeCooldown > 1 ? 's' : ''} before cooldown. Please wait!`,
        cooldown_remaining: cooldownDuration
      });
    }
  }

  let trackId = normalizeSpotifyTrackId(req.body.track_id);
  if (!trackId && req.body.track_url) {
    trackId = normalizeSpotifyTrackId(parseSpotifyUrl(req.body.track_url));
    if (!trackId) return res.status(400).json({ error: 'Invalid Spotify URL.' });
  }
  if (!trackId) return res.status(400).json({ error: 'Track ID or URL required' });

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
    if ((await getConfig(instanceId, 'ban_explicit')) === 'true' && trackInfo.explicit) {
      return res.status(403).json({ error: 'Explicit songs are not allowed.' });
    }

    const maxDuration = parseInt((await getConfig(instanceId, 'max_song_duration')) || '0', 10);
    if (maxDuration > 0 && trackInfo.duration_ms > maxDuration * 1000) {
      return res.status(403).json({ error: 'Song is too long.' });
    }

    const upcoming = await listUpcomingOrdered(instanceId);
    if (upcoming.some((t) => t.track_id === trackId)) {
      return res.status(409).json({ error: 'This song is already in the queue.' });
    }

    return await acceptTrackToLocalQueue(
      req,
      instance,
      instanceId,
      fingerprintId,
      fingerprint,
      trackInfo,
      now,
      res
    );
  } catch (error) {
    if (sendSpotifyUnavailable(res, error)) return;
    logger.error('queue_add_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to queue track' });
  }
});

/**
 * Undo own pending queue item (within undo depth). Refunds cooldown charge for that accept.
 */
router.post('/undo', guestUndoLimiter, async (req, res) => {
  const instanceId = req.instanceId;
  const fingerprintId = resolveGuestFingerprint(req);
  if (!fingerprintId) return res.status(400).json({ error: 'Could not fingerprint your device.' });

  if ((await getConfig(instanceId, 'queue_undo_enabled')) === 'false') {
    return res.status(503).json({ error: 'Undo is currently disabled.' });
  }

  const maxSongs = await getEffectiveUndoMaxSongs(instanceId);
  const queueItemId = req.body.queue_item_id;

  const ownPending = await query(
    `SELECT * FROM queue_items
     WHERE instance_id = $1 AND fingerprint_id = $2 AND status = 'pending'
     ORDER BY created_at DESC`,
    [instanceId, fingerprintId]
  );
  const eligible = ownPending.rows.slice(0, maxSongs);
  if (!eligible.length) {
    return res.status(404).json({ error: 'No songs available to undo.' });
  }

  let target = eligible[0];
  if (queueItemId) {
    target = eligible.find((r) => r.id === queueItemId);
    if (!target) {
      return res.status(403).json({ error: 'That song cannot be undone right now.' });
    }
  }

  const updated = await queryOne(
    `UPDATE queue_items SET status = 'removed', finished_at = NOW()
     WHERE id = $1 AND instance_id = $2 AND status = 'pending'
     RETURNING *`,
    [target.id, instanceId]
  );
  if (!updated) {
    return res.status(409).json({ error: 'That song can no longer be undone.' });
  }

  // Refund the success charge for this specific queue row (fallback for legacy rows without queue_item_id).
  const refundByItem = await query(
    `DELETE FROM queue_attempts
     WHERE instance_id = $1 AND queue_item_id = $2 AND status = 'success'`,
    [instanceId, updated.id]
  );
  if ((refundByItem.rowCount || 0) === 0) {
    await query(
      `DELETE FROM queue_attempts
       WHERE id = (
         SELECT id FROM queue_attempts
         WHERE instance_id = $1 AND fingerprint_id = $2 AND track_id = $3 AND status = 'success'
           AND queue_item_id IS NULL
         ORDER BY timestamp DESC
         LIMIT 1
       )`,
      [instanceId, fingerprintId, updated.track_id]
    );
  }

  // Clear active cooldown if they no longer exceed the budget.
  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId]
  );
  if (fingerprint) {
    const now = Math.floor(Date.now() / 1000);
    const cooldownIds = await getCooldownFingerprintIds(instanceId, fingerprint);
    const songsBeforeCooldown = await getEffectiveSongsBeforeCooldown(instanceId);
    const cooldownDuration = parseInt((await getConfig(instanceId, 'cooldown_duration')) || '300', 10);
    if (cooldownIds.length) {
      const placeholders = cooldownIds.map((_, i) => `$${i + 3}`).join(',');
      const statusList = COOLDOWN_CHARGE_STATUSES.map((_, i) => `$${i + 3 + cooldownIds.length}`).join(',');
      const recent = await queryOne(
        `SELECT COUNT(*)::int AS count FROM queue_attempts
         WHERE instance_id = $1 AND fingerprint_id IN (${placeholders})
           AND status IN (${statusList}) AND timestamp > $2`,
        [instanceId, now - cooldownDuration, ...cooldownIds, ...COOLDOWN_CHARGE_STATUSES]
      );
      if ((recent?.count || 0) < songsBeforeCooldown) {
        await query(
          `UPDATE fingerprints SET cooldown_expires = NULL
           WHERE instance_id = $1 AND id IN (${placeholders}) AND cooldown_expires > $2`,
          [instanceId, now, ...cooldownIds]
        );
      }
    }
  }

  invalidateQueueCache(instanceId);
  logger.info('queue_track_undone', {
    ...logger.requestFields(req),
    instanceId,
    fingerprintId,
    queueItemId: updated.id,
    trackId: updated.track_id
  });
  res.json({
    success: true,
    message: `Removed: ${updated.track_name}`,
    queue_item_id: updated.id
  });
});

router.post('/vote', guestVoteLimiter, async (req, res) => {
  const instanceId = req.instanceId;
  if (!(await isEffectiveVotingEnabled(instanceId))) {
    return res.status(503).json({ error: 'Voting is currently disabled.' });
  }

  const { queue_item_id, track_id, direction: dir } = req.body;
  const fingerprintId = resolveGuestFingerprint(req);
  const downvoteEnabled = (await getConfig(instanceId, 'voting_downvote_enabled')) !== 'false';
  if ((!queue_item_id && !track_id) || !fingerprintId) {
    return res.status(400).json({ error: 'Queue item (or track) and fingerprint required' });
  }

  const direction = dir === -1 ? -1 : 1;
  if (dir === -1 && !downvoteEnabled) return res.status(400).json({ error: 'Downvotes are disabled.' });

  const fingerprint = await queryOne(
    'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
    [instanceId, fingerprintId]
  );
  if (!fingerprint) return res.status(400).json({ error: 'Invalid fingerprint' });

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

  let item = null;
  if (queue_item_id) {
    if (!isUuid(queue_item_id)) return res.status(400).json({ error: 'Invalid queue item' });
    item = await queryOne(
      `SELECT * FROM queue_items WHERE instance_id = $1 AND id = $2 AND status IN ('pending', 'handed_off', 'playing')`,
      [instanceId, queue_item_id]
    );
  } else {
    item = await queryOne(
      `SELECT * FROM queue_items
       WHERE instance_id = $1 AND track_id = $2 AND status IN ('pending', 'handed_off', 'playing')
       ORDER BY created_at DESC LIMIT 1`,
      [instanceId, track_id]
    );
  }
  if (!item) {
    return res.status(400).json({ error: 'Voting is only available for songs in the SpotiQueue list.' });
  }
  if (item.status === 'handed_off') {
    return res.status(400).json({ error: 'This song is locked and sent to Spotify.' });
  }
  if (item.fingerprint_id && item.fingerprint_id === fingerprintId) {
    return res.status(400).json({ error: 'You cannot vote on your own song.' });
  }

  const existing = await queryOne(
    'SELECT id, direction FROM votes WHERE instance_id = $1 AND queue_item_id = $2 AND fingerprint_id = $3',
    [instanceId, item.id, fingerprintId]
  );

  try {
    if (existing) {
      if (existing.direction === direction) {
        await query(
          'DELETE FROM votes WHERE instance_id = $1 AND queue_item_id = $2 AND fingerprint_id = $3',
          [instanceId, item.id, fingerprintId]
        );
      } else {
        await query(
          'UPDATE votes SET direction = $4 WHERE instance_id = $1 AND queue_item_id = $2 AND fingerprint_id = $3',
          [instanceId, item.id, fingerprintId, direction]
        );
      }
    } else {
      await query(
        `INSERT INTO votes (instance_id, track_id, queue_item_id, fingerprint_id, direction)
         VALUES ($1, $2, $3, $4, $5)`,
        [instanceId, item.track_id, item.id, fingerprintId, direction]
      );
    }

    const net = await queryOne(
      'SELECT COALESCE(SUM(direction), 0)::int AS net FROM votes WHERE instance_id = $1 AND queue_item_id = $2',
      [instanceId, item.id]
    );
    const userVoteRow = await queryOne(
      'SELECT direction FROM votes WHERE instance_id = $1 AND queue_item_id = $2 AND fingerprint_id = $3',
      [instanceId, item.id, fingerprintId]
    );

    invalidateQueueCache(instanceId);
    const votesByQueueItem = {
      [String(item.id)]: await loadVoteCountForQueueItem(instanceId, item.id)
    };
    res.json({
      userVote: userVoteRow?.direction ?? null,
      votes: net?.net ?? 0,
      queue_item_id: item.id,
      votesByQueueItem
    });
  } catch (err) {
    logger.error('queue_vote_error', { ...logger.requestFields(req), ...logger.errorFields(err) });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Could not save your vote. Try again.' });
    }
  }
});

router.get('/votes', guestVotesPollLimiter, async (req, res) => {
  const instanceId = req.instanceId;
  const fingerprintId = resolveGuestFingerprint(req);
  const votingEnabled = await isEffectiveVotingEnabled(instanceId);
  const downvoteEnabled = (await getConfig(instanceId, 'voting_downvote_enabled')) !== 'false';

  res.set('Cache-Control', 'private, no-store');
  res.set('Vary', 'Cookie');

  if (!votingEnabled) {
    return res.json({ votes: {}, userVotes: {}, enabled: false, downvoteEnabled: false });
  }

  const votes = await loadVoteCountsForInstance(instanceId);

  let userVotes = {};
  if (fingerprintId) {
    const rows = await query(
      `SELECT queue_item_id, direction FROM votes
       WHERE instance_id = $1 AND fingerprint_id = $2 AND queue_item_id IS NOT NULL`,
      [instanceId, fingerprintId]
    );
    rows.rows.forEach((row) => {
      userVotes[row.queue_item_id] = row.direction;
    });
  }

  res.json({ votes, userVotes, enabled: true, downvoteEnabled, by: 'queue_item_id' });
});

module.exports = router;
module.exports.processAllPlaybackAdvances = processAllPlaybackAdvances;
module.exports.applyCooldownAfterCharge = applyCooldownAfterCharge;
module.exports.chargeQueueAttempt = chargeQueueAttempt;
module.exports.getCooldownFingerprintIds = getCooldownFingerprintIds;
module.exports.invalidateQueueCache = invalidateQueueCache;
module.exports.acceptTrackToLocalQueue = acceptTrackToLocalQueue;
module.exports.isUuid = isUuid;
