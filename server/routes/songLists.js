const express = require('express');
const { queryOne } = require('../db/pool');
const { getConfig } = require('../utils/config');
const { searchTracks, getTrack, parseSpotifyUrl } = require('../utils/spotify');
const {
  listEntries,
  createRequest,
  isSongListVisibleToGuests,
  isAnySongListVisibleToGuests
} = require('../utils/songLists');
const { resolveGuestFingerprint } = require('../utils/guestFingerprint');
const { spotifySearchLimiter, spotifyMutateLimiter } = require('../middleware/platformSpotifyRateLimit');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

/** Guest-facing song lists: browse allowed/banned songs + request additions. */
router.get('/', async (req, res) => {
  try {
    const list = req.query.list === 'deny' ? 'deny' : 'allow';
    if (!(await isAnySongListVisibleToGuests(req.instanceId))) {
      return res.status(403).json({ error: 'Song lists are not available for this queue.', code: 'song_lists_hidden' });
    }
    if (!(await isSongListVisibleToGuests(req.instanceId, list))) {
      return res.status(403).json({ error: 'This song list is not available for guests.', code: 'song_list_hidden' });
    }
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const { entries, total } = await listEntries(req.instanceId, list, { q, page, limit });
    res.json({
      entries: entries.map((e) => ({
        track_id: e.track_id,
        track_name: e.track_name,
        artist_name: e.artist_name,
        album_art: e.album_art
      })),
      total,
      page,
      limit,
      has_more: page * limit < total
    });
  } catch (error) {
    logger.error('song_list_guest_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to load songs' });
  }
});

router.post('/search', spotifySearchLimiter, async (req, res) => {
  try {
    const query = req.body?.query;
    if (typeof query !== 'string' || !query.trim()) return res.status(400).json({ error: 'Search query required' });
    const tracks = await searchTracks(req.instance, query, 10);
    res.json({ tracks });
  } catch (error) {
    logger.error('song_list_guest_search_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(error.message.includes('authentication') ? 401 : 500).json({
      error: error.message || 'Failed to search tracks'
    });
  }
});

router.post('/requests', spotifyMutateLimiter, async (req, res) => {
  try {
    if ((await getConfig(req.instanceId, 'song_requests_enabled')) !== 'true') {
      return res.status(403).json({ error: 'Song requests are not enabled for this queue.', code: 'requests_disabled' });
    }

    const rawId = req.body?.track_id;
    const rawUrl = req.body?.track_url;
    let trackId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!trackId && typeof rawUrl === 'string' && rawUrl) {
      trackId = parseSpotifyUrl(rawUrl);
    }
    if (!trackId) return res.status(400).json({ error: 'Track ID or URL required' });

    let track;
    try {
      track = await getTrack(req.instance, trackId);
    } catch (error) {
      return res.status(400).json({ error: 'Could not find that song on Spotify.' });
    }

    const fingerprintId = resolveGuestFingerprint(req);
    let requestedBy = null;
    if (fingerprintId) {
      const fp = await queryOne(
        'SELECT username FROM fingerprints WHERE instance_id = $1 AND id = $2',
        [req.instanceId, fingerprintId]
      );
      requestedBy = fp?.username || null;
    }

    const result = await createRequest(req.instanceId, fingerprintId, requestedBy, track);
    if (!result.ok) {
      return res.status(409).json({ error: 'This song was already requested.' });
    }

    logger.info('guest_song_requested', {
      ...logger.requestFields(req),
      trackId: track.id,
      fingerprintId: fingerprintId || null
    });
    res.json({ success: true, message: 'Song request sent. The host will review it.' });
  } catch (error) {
    logger.error('guest_song_request_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to submit song request' });
  }
});

module.exports = router;
