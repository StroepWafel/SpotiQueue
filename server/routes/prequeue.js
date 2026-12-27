const express = require('express');
const crypto = require('crypto');
const { query, queryOne, queryMany } = require('../db/pool');
const { resolveGuestFingerprint } = require('../utils/guestFingerprint');
const { getConfig } = require('../utils/config');
const { getGuestAuthRequirements, sendAuthRequiredResponse } = require('../utils/guest-auth');
const { getTrack, addToQueue, getQueue, parseSpotifyUrl } = require('../utils/spotify');
const { requireAdminSession } = require('../middleware/adminSession');

const router = express.Router({ mergeParams: true });

router.post('/submit', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const instance = req.instance;
    if ((await getConfig(instanceId, 'prequeue_enabled')) !== 'true') {
      return res.status(503).json({ error: 'Prequeue is currently disabled.' });
    }

    const fingerprintId = resolveGuestFingerprint(req);
    let trackId = req.body.track_id;
    if (!fingerprintId) return res.status(400).json({ error: 'Missing fingerprint' });

    const fingerprint = await queryOne(
      'SELECT * FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!fingerprint) return res.status(400).json({ error: 'Could not fingerprint your device.' });

    const authReq = await getGuestAuthRequirements(fingerprint, instanceId);
    if (authReq.authRequired) return sendAuthRequiredResponse(res, authReq);

    if ((await getConfig(instanceId, 'require_username')) === 'true' && !fingerprint.username) {
      return res.status(400).json({
        error: 'Username is required. Please refresh the page and enter your username.'
      });
    }

    if (!trackId && req.body.track_url) {
      trackId = parseSpotifyUrl(req.body.track_url);
      if (!trackId) return res.status(400).json({ error: 'Invalid Spotify URL.' });
    }
    if (!trackId) return res.status(400).json({ error: 'Missing track ID or URL' });

    const trackInfo = await getTrack(instance, trackId);

    const maxDuration = parseInt((await getConfig(instanceId, 'max_song_duration')) || '0', 10);
    if (maxDuration > 0 && trackInfo.duration_ms > maxDuration * 1000) {
      return res.status(403).json({ error: 'Song is too long.' });
    }

    try {
      const currentQueue = await getQueue(instance);
      const isDup =
        currentQueue.queue.some((t) => t.id === trackId) ||
        (currentQueue.currently_playing && currentQueue.currently_playing.id === trackId);
      if (isDup) return res.status(409).json({ error: 'This song is already in the queue.' });
    } catch {
      /* ignore */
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
      [
        prequeueId,
        instanceId,
        fingerprintId,
        trackId,
        trackInfo.name,
        trackInfo.artists,
        trackInfo.album_art || null,
        now
      ]
    );

    res.json({ success: true, prequeue_id: prequeueId, message: 'Track submitted for approval' });
  } catch (error) {
    console.error('Prequeue error:', error);
    res.status(500).json({ error: error.message || 'Failed to submit track' });
  }
});

router.post('/approve/:prequeueId', requireAdminSession, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const instance = req.instance;
    const { prequeueId } = req.params;

    const prequeue = await queryOne(
      'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId]
    );
    if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
    if (prequeue.status !== 'pending') return res.status(400).json({ error: 'Track already processed' });

    const trackInfo = await getTrack(instance, prequeue.track_id);
    await addToQueue(instance, trackInfo.uri);

    await query(
      'UPDATE prequeue SET status = $3, approved_by = $4 WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId, 'approved', req.body.approved_by || 'admin']
    );

    const now = Math.floor(Date.now() / 1000);
    await query(
      `INSERT INTO queue_attempts (instance_id, fingerprint_id, track_id, track_name, artist_name, status, timestamp)
       VALUES ($1, $2, $3, $4, $5, 'success', $6)`,
      [instanceId, prequeue.fingerprint_id, prequeue.track_id, prequeue.track_name, prequeue.artist_name, now]
    );

    res.json({ success: true, message: `Approved: ${prequeue.track_name}` });
  } catch (error) {
    console.error('Approve error:', error);
    res.status(500).json({ error: error.message || 'Failed to approve track' });
  }
});

router.post('/decline/:prequeueId', requireAdminSession, async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { prequeueId } = req.params;

    const prequeue = await queryOne(
      'SELECT * FROM prequeue WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId]
    );
    if (!prequeue) return res.status(404).json({ error: 'Prequeue entry not found' });
    if (prequeue.status !== 'pending') return res.status(400).json({ error: 'Track already processed' });

    await query(
      'UPDATE prequeue SET status = $3, approved_by = $4 WHERE instance_id = $1 AND id = $2',
      [instanceId, prequeueId, 'declined', req.body.approved_by || 'admin']
    );

    res.json({ success: true, message: `Declined: ${prequeue.track_name}` });
  } catch (error) {
    console.error('Decline error:', error);
    res.status(500).json({ error: error.message || 'Failed to decline track' });
  }
});

router.get('/pending', requireAdminSession, async (req, res) => {
  try {
    const pending = await queryMany(
      `SELECT * FROM prequeue WHERE instance_id = $1 AND status = 'pending' ORDER BY created_at DESC`,
      [req.instanceId]
    );
    res.json({ pending });
  } catch (error) {
    console.error('Pending error:', error);
    res.status(500).json({ error: 'Failed to get pending requests' });
  }
});

module.exports = router;