const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { requireAdminSession } = require('../middleware/adminSession');
const {
  getQueue,
  skipToNext,
  clearSpotifyQueue,
  pausePlayback,
  resumePlayback,
  NoActiveDeviceError,
  NO_ACTIVE_DEVICE_MESSAGE
} = require('../utils/spotify');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

router.use(requireAdminSession);

async function loadInstanceRecord(instanceId) {
  return queryOne('SELECT * FROM instances WHERE id = $1', [instanceId]);
}

router.get('/live-queue', async (req, res) => {
  try {
    const instance = await loadInstanceRecord(req.instanceId);
    if (!instance) return res.status(404).json({ error: 'Instance not found' });

    let queuePayload = { currently_playing: null, queue: [] };
    let playerError = null;
    try {
      queuePayload = await getQueue(instance);
    } catch (err) {
      playerError = err.message || 'Failed to load Spotify queue';
      logger.warn('admin_live_queue_load_failed', { instanceId: req.instanceId, error: err.message });
    }

    const guestQueued = await queryMany(
      `SELECT DISTINCT track_id FROM queue_attempts
       WHERE instance_id = $1 AND status = 'success' AND track_id IS NOT NULL`,
      [req.instanceId]
    );
    const guestTrackIds = new Set(guestQueued.map((r) => r.track_id));

    const voteRows = await queryMany(
      'SELECT track_id, COALESCE(SUM(direction), 0)::int AS net FROM votes WHERE instance_id = $1 GROUP BY track_id',
      [req.instanceId]
    );
    const votes = Object.fromEntries(voteRows.map((r) => [r.track_id, r.net]));

    const queue = (queuePayload.queue || []).map((t, index) => ({
      ...t,
      position: index + 1,
      guest_queued: guestTrackIds.has(t.id),
      votes: votes[t.id] || 0
    }));

    res.json({
      currently_playing: queuePayload.currently_playing,
      queue,
      votes,
      player_error: playerError
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/live-queue/skip', async (req, res) => {
  try {
    const instance = await loadInstanceRecord(req.instanceId);
    await skipToNext(instance);
    res.json({ success: true, message: 'Skipped to next track.' });
  } catch (err) {
    if (err instanceof NoActiveDeviceError) {
      return res.status(503).json({ error: NO_ACTIVE_DEVICE_MESSAGE });
    }
    res.status(500).json({ error: err.message });
  }
});

router.post('/live-queue/clear', async (req, res) => {
  try {
    const instance = await loadInstanceRecord(req.instanceId);
    const result = await clearSpotifyQueue(instance);
    res.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof NoActiveDeviceError) {
      return res.status(503).json({ error: NO_ACTIVE_DEVICE_MESSAGE });
    }
    res.status(500).json({ error: err.message });
  }
});

router.post('/live-queue/playback', async (req, res) => {
  try {
    const instance = await loadInstanceRecord(req.instanceId);
    const action = req.body?.action;
    if (action === 'pause') await pausePlayback(instance);
    else if (action === 'resume') await resumePlayback(instance);
    else return res.status(400).json({ error: 'action must be pause or resume' });
    res.json({ success: true });
  } catch (err) {
    if (err instanceof NoActiveDeviceError) {
      return res.status(503).json({ error: NO_ACTIVE_DEVICE_MESSAGE });
    }
    res.status(500).json({ error: err.message });
  }
});

router.post('/live-queue/ban', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { track_id, artist_id, reason } = req.body || {};
    if (!track_id) return res.status(400).json({ error: 'track_id required' });

    await query(
      `INSERT INTO banned_tracks (instance_id, track_id, artist_id, reason) VALUES ($1, $2, $3, $4)
       ON CONFLICT (instance_id, track_id) DO NOTHING`,
      [instanceId, track_id, artist_id || null, reason || 'Banned from live queue']
    );
    res.json({ success: true, message: 'Track added to ban list.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;