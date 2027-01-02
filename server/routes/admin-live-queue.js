const express = require('express');
const { query, queryOne } = require('../db/pool');
const { isUuid } = require('./queue');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

router.param('id', (req, res, next, id) => {
  if (!isUuid(id)) return res.status(404).json({ error: 'Queue item not found' });
  next();
});

async function buildAdminQueueResponse(req, payload) {
  const { getVoteBumpSettings, buildVoteBumpPreview } = require('../utils/localQueue');
  const bump = await getVoteBumpSettings(req.instanceId);
  return {
    success: true,
    server_time: Date.now(),
    ...payload,
    vote_bump_settings: {
      ...bump,
      preview: buildVoteBumpPreview(bump)
    }
  };
}

router.get('/queue', async (req, res) => {
  try {
    const { buildCurrentQueuePayload } = require('../utils/localQueue');
    const payload = await buildCurrentQueuePayload(req.instance, {
      includeFingerprintIds: true,
      viewerFingerprintId: null
    });
    res.json(await buildAdminQueueResponse(req, payload));
  } catch (error) {
    logger.error('admin_queue_fetch_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: error.message || 'Failed to load queue' });
  }
});

router.post('/queue/reorder', async (req, res) => {
  const orderedIds = req.body?.ordered_ids;
  if (!Array.isArray(orderedIds) || !orderedIds.length || orderedIds.length > 1000 || !orderedIds.every(isUuid)) {
    return res.status(400).json({ error: 'ordered_ids required' });
  }
  const instanceId = req.instanceId;
  try {
    let pos = 1;
    for (const id of orderedIds) {
      await query(
        `UPDATE queue_items SET home_position = $3
         WHERE instance_id = $1 AND id = $2 AND status = 'pending'`,
        [instanceId, id, pos]
      );
      pos += 1;
    }
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(instanceId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to reorder' });
  }
});

router.delete('/queue/items/:id', async (req, res) => {
  const instanceId = req.instanceId;
  const item = await queryOne(
    `SELECT * FROM queue_items WHERE instance_id = $1 AND id = $2 AND status = 'pending'`,
    [instanceId, req.params.id]
  );
  if (!item) return res.status(404).json({ error: 'Item not found or not removable' });
  await query(
    `UPDATE queue_items SET status = 'removed', finished_at = NOW() WHERE id = $1`,
    [item.id]
  );
  const { invalidateQueueCache } = require('./queue');
  invalidateQueueCache(instanceId);
  res.json({ success: true, message: `Removed: ${item.track_name}` });
});

function handleModerationError(res, error) {
  if (error.status) {
    return res.status(error.status).json({
      error: error.message,
      code: error.code
    });
  }
  logger.error('queue_row_moderation_error', { ...logger.errorFields(error) });
  return res.status(500).json({ error: error.message || 'Action failed' });
}

router.post('/queue/items/:id/ban-track', async (req, res) => {
  try {
    const {
      getPendingQueueItem,
      banTrackForInstance
    } = require('../utils/guestModeration');
    const item = await getPendingQueueItem(req.instanceId, req.params.id);
    if (!item) return res.status(404).json({ error: 'Queue item not found or not pending' });
    const result = await banTrackForInstance(req.instanceId, {
      trackId: item.track_id,
      trackName: item.track_name,
      artistName: item.artist_name,
      albumArt: item.album_art,
      reason: 'Banned from live queue'
    });
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(req.instanceId);
    logger.info('queue_ban_track', {
      ...logger.requestFields(req),
      instanceId: req.instanceId,
      queueItemId: item.id,
      trackId: item.track_id
    });
    res.json({ success: true, message: result.message });
  } catch (error) {
    handleModerationError(res, error);
  }
});

router.post('/queue/items/:id/block-device', async (req, res) => {
  try {
    const {
      getPendingQueueItem,
      blockDeviceForInstance
    } = require('../utils/guestModeration');
    const item = await getPendingQueueItem(req.instanceId, req.params.id);
    if (!item) return res.status(404).json({ error: 'Queue item not found or not pending' });
    const result = await blockDeviceForInstance(req.instanceId, item.fingerprint_id);
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(req.instanceId);
    logger.info('queue_block_device', {
      ...logger.requestFields(req),
      instanceId: req.instanceId,
      queueItemId: item.id,
      fingerprintId: item.fingerprint_id
    });
    res.json({ success: true, message: result.message });
  } catch (error) {
    handleModerationError(res, error);
  }
});

router.post('/queue/items/:id/force-cooldown', async (req, res) => {
  try {
    const {
      getPendingQueueItem,
      forceCooldownForFingerprint
    } = require('../utils/guestModeration');
    const item = await getPendingQueueItem(req.instanceId, req.params.id);
    if (!item) return res.status(404).json({ error: 'Queue item not found or not removable' });
    const result = await forceCooldownForFingerprint(req.instanceId, item.fingerprint_id);
    logger.info('queue_force_cooldown', {
      ...logger.requestFields(req),
      instanceId: req.instanceId,
      queueItemId: item.id,
      fingerprintId: item.fingerprint_id
    });
    res.json({ success: true, ...result });
  } catch (error) {
    handleModerationError(res, error);
  }
});

router.post('/queue/clear', async (req, res) => {
  const instanceId = req.instanceId;
  await query(
    `UPDATE queue_items SET status = 'removed', finished_at = NOW()
     WHERE instance_id = $1 AND status = 'pending'`,
    [instanceId]
  );
  const { invalidateQueueCache } = require('./queue');
  invalidateQueueCache(instanceId);
  res.json({ success: true, message: 'Upcoming cleared' });
});

router.post('/queue/skip', async (req, res) => {
  const { skipToNextPending, buildAdminQueuePayloadAfterSkip } = require('../utils/localQueue');
  const { isNoActiveDeviceError, NO_ACTIVE_DEVICE_MESSAGE } = require('../utils/spotify');
  const instanceId = req.instanceId;
  let skipMeta = null;
  try {
    skipMeta = await skipToNextPending(req.instance, instanceId);
  } catch (err) {
    if (!isNoActiveDeviceError(err)) {
      logger.warn('admin_skip_failed', { ...logger.requestFields(req), ...logger.errorFields(err) });
    }
    const noDevice = isNoActiveDeviceError(err);
    if (noDevice) {
      const { invalidateQueueCache } = require('./queue');
      invalidateQueueCache(instanceId);
      return res.status(503).json({
        error: NO_ACTIVE_DEVICE_MESSAGE,
        code: 'no_active_device'
      });
    }
    return res.status(500).json({ error: err.message || 'Skip failed' });
  }
  const { invalidateQueueCache } = require('./queue');
  invalidateQueueCache(instanceId);
  try {
    const payload = await buildAdminQueuePayloadAfterSkip(req.instance, skipMeta || {});
    res.json(await buildAdminQueueResponse(req, payload));
  } catch (error) {
    logger.error('admin_skip_payload_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.json({ success: true });
  }
});

router.post('/queue/pause', async (req, res) => {
  const { pausePlayback, isNoActiveDeviceError, NO_ACTIVE_DEVICE_MESSAGE } = require('../utils/spotify');
  try {
    await pausePlayback(req.instance);
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(req.instanceId);
    res.json({ success: true });
  } catch (error) {
    const noDevice = isNoActiveDeviceError(error);
    res.status(noDevice ? 503 : 500).json({
      error: noDevice ? NO_ACTIVE_DEVICE_MESSAGE : error.message || 'Failed to pause',
      code: noDevice ? 'no_active_device' : 'pause_failed'
    });
  }
});

router.post('/queue/play', async (req, res) => {
  const { startNextPending } = require('../utils/localQueue');
  const {
    getNowPlaying,
    resumePlayback,
    isNoActiveDeviceError,
    NO_ACTIVE_DEVICE_MESSAGE
  } = require('../utils/spotify');
  const instanceId = req.instanceId;
  try {
    const nowPlaying = await getNowPlaying(req.instance);
    if (nowPlaying?.id) {
      if (nowPlaying.is_playing !== true) {
        await resumePlayback(req.instance);
      }
    } else {
      await startNextPending(req.instance, instanceId);
    }
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(instanceId);
    res.json({ success: true });
  } catch (error) {
    const noDevice = isNoActiveDeviceError(error);
    res.status(noDevice ? 503 : 500).json({
      error: noDevice ? NO_ACTIVE_DEVICE_MESSAGE : error.message || 'Failed to play',
      code: noDevice ? 'no_active_device' : 'play_failed'
    });
  }
});

router.post('/queue/seek', async (req, res) => {
  const { seekPlayback, getNowPlaying, isNoActiveDeviceError, NO_ACTIVE_DEVICE_MESSAGE } = require('../utils/spotify');
  const positionMs = parseInt(req.body?.position_ms, 10);
  if (!Number.isFinite(positionMs) || positionMs < 0) {
    return res.status(400).json({ error: 'position_ms must be a non-negative number' });
  }
  try {
    const nowPlaying = await getNowPlaying(req.instance);
    if (nowPlaying?.duration_ms != null && positionMs > nowPlaying.duration_ms) {
      return res.status(400).json({ error: 'position_ms exceeds track duration' });
    }
    await seekPlayback(req.instance, positionMs);
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(req.instanceId);
    res.json({ success: true });
  } catch (error) {
    const noDevice = isNoActiveDeviceError(error);
    res.status(noDevice ? 503 : 500).json({
      error: noDevice ? NO_ACTIVE_DEVICE_MESSAGE : error.message || 'Failed to seek',
      code: noDevice ? 'no_active_device' : 'seek_failed'
    });
  }
});

router.post('/queue/clear-spotify', async (req, res) => {
  const { clearSpotifyQueue, isNoActiveDeviceError, NO_ACTIVE_DEVICE_MESSAGE } = require('../utils/spotify');
  try {
    const result = await clearSpotifyQueue(req.instance);
    if (!result.cleared) {
      return res.status(400).json({ error: result.message });
    }
    const { invalidateQueueCache } = require('./queue');
    invalidateQueueCache(req.instanceId);
    res.json({ success: true, message: result.message });
  } catch (error) {
    const noDevice = isNoActiveDeviceError(error);
    res.status(noDevice ? 503 : 500).json({
      error: noDevice ? NO_ACTIVE_DEVICE_MESSAGE : error.message || 'Failed to clear Spotify queue',
      code: noDevice ? 'no_active_device' : 'clear_spotify_failed'
    });
  }
});

module.exports = router;
