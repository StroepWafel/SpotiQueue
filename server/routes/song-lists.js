const express = require('express');
const { query, queryOne, queryMany } = require('../db/pool');
const { resolveGuestFingerprint } = require('../utils/guestFingerprint');
const { requireAdminSession } = require('../middleware/adminSession');
const {
  getPlaylistMeta,
  getPlaylistTracks,
  getAlbumMeta,
  getAlbumTracks,
  getTrack,
  parseSpotifyUrl
} = require('../utils/spotify');

const router = express.Router({ mergeParams: true });

async function loadInstance(instanceId) {
  return queryOne('SELECT * FROM instances WHERE id = $1', [instanceId]);
}

router.get('/guest/browse', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { getConfig } = require('../utils/config');
    const listType = req.query.type === 'blacklist' ? 'blacklist' : 'whitelist';
    const visibleKey = listType === 'blacklist' ? 'song_blacklist_visible' : 'song_whitelist_visible';
    if ((await getConfig(instanceId, visibleKey)) !== 'true') {
      return res.status(404).json({ error: 'Song list not available' });
    }

    const playlists = await queryMany(
      'SELECT id, name, list_type FROM song_playlists WHERE instance_id = $1 AND list_type = $2 ORDER BY created_at ASC',
      [instanceId, listType]
    );
    const tracks = await queryMany(
      `SELECT t.track_id, t.track_name, t.artist_name, t.album_art, p.name AS playlist_name
       FROM song_playlist_tracks t
       JOIN song_playlists p ON p.id = t.playlist_id
       WHERE p.instance_id = $1 AND p.list_type = $2
       ORDER BY t.added_at DESC LIMIT 500`,
      [instanceId, listType]
    );
    res.json({ list_type: listType, playlists, tracks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/guest/request', async (req, res) => {
  try {
    const instanceId = req.instanceId;
    const { getConfig } = require('../utils/config');
    if ((await getConfig(instanceId, 'song_requests_enabled')) !== 'true') {
      return res.status(403).json({ error: 'Song requests are disabled.' });
    }
    const fingerprintId = resolveGuestFingerprint(req);
    if (!fingerprintId) return res.status(400).json({ error: 'fingerprint required' });
    const fingerprint = await queryOne(
      'SELECT id FROM fingerprints WHERE instance_id = $1 AND id = $2',
      [instanceId, fingerprintId]
    );
    if (!fingerprint) return res.status(400).json({ error: 'Could not fingerprint your device.' });

    let trackId = req.body.track_id;
    if (!trackId && req.body.track_url) {
      trackId = parseSpotifyUrl(req.body.track_url);
    }
    if (!trackId) return res.status(400).json({ error: 'track required' });

    const instance = await loadInstance(instanceId);
    const track = await getTrack(instance, trackId);

    await query(
      `INSERT INTO song_list_requests (instance_id, fingerprint_id, track_id, track_name, artist_name, album_art, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
      [instanceId, fingerprintId, trackId, track.name, track.artists, track.album_art || null]
    );
    res.json({ success: true, message: 'Request submitted for review.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const admin = express.Router({ mergeParams: true });
admin.use(requireAdminSession);

admin.get('/playlists', async (req, res) => {
  try {
    const rows = await queryMany(
      `SELECT p.*, COUNT(t.id)::int AS track_count
       FROM song_playlists p
       LEFT JOIN song_playlist_tracks t ON t.playlist_id = p.id
       WHERE p.instance_id = $1
       GROUP BY p.id
       ORDER BY p.created_at DESC`,
      [req.instanceId]
    );
    res.json({ playlists: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.post('/playlists', async (req, res) => {
  try {
    const { name, list_type, spotify_playlist_id, auto_push } = req.body || {};
    if (!name || !list_type) return res.status(400).json({ error: 'name and list_type required' });
    if (!['whitelist', 'blacklist', 'requests'].includes(list_type)) {
      return res.status(400).json({ error: 'invalid list_type' });
    }
    const row = await queryOne(
      `INSERT INTO song_playlists (instance_id, name, list_type, spotify_playlist_id, auto_push)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        req.instanceId,
        String(name).trim(),
        list_type,
        spotify_playlist_id || null,
        auto_push === true
      ]
    );
    res.json({ playlist: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.delete('/playlists/:playlistId', async (req, res) => {
  try {
    const result = await query('DELETE FROM song_playlists WHERE instance_id = $1 AND id = $2', [
      req.instanceId,
      req.params.playlistId
    ]);
    if (!result.rowCount) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.get('/playlists/:playlistId/tracks', async (req, res) => {
  try {
    const playlist = await queryOne(
      'SELECT * FROM song_playlists WHERE instance_id = $1 AND id = $2',
      [req.instanceId, req.params.playlistId]
    );
    if (!playlist) return res.status(404).json({ error: 'Not found' });
    const tracks = await queryMany(
      'SELECT * FROM song_playlist_tracks WHERE playlist_id = $1 ORDER BY added_at DESC',
      [playlist.id]
    );
    res.json({ playlist, tracks });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.post('/playlists/:playlistId/tracks', async (req, res) => {
  try {
    const instance = await loadInstance(req.instanceId);
    const playlist = await queryOne(
      'SELECT * FROM song_playlists WHERE instance_id = $1 AND id = $2',
      [req.instanceId, req.params.playlistId]
    );
    if (!playlist) return res.status(404).json({ error: 'Not found' });

    let trackId = req.body.track_id;
    if (!trackId && req.body.track_url) trackId = parseSpotifyUrl(req.body.track_url);
    if (!trackId) return res.status(400).json({ error: 'track_id or track_url required' });

    const track = await getTrack(instance, trackId);
    await query(
      `INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name, artist_name, album_art)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (playlist_id, track_id) DO NOTHING`,
      [playlist.id, trackId, track.name, track.artists, track.album_art || null]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.delete('/playlists/:playlistId/tracks/:trackId', async (req, res) => {
  try {
  await query(
      `DELETE FROM song_playlist_tracks t
       USING song_playlists p
       WHERE t.playlist_id = p.id AND p.instance_id = $1 AND p.id = $2 AND t.track_id = $3`,
      [req.instanceId, req.params.playlistId, req.params.trackId]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.post('/playlists/:playlistId/import-spotify', async (req, res) => {
  try {
    const instance = await loadInstance(req.instanceId);
    const playlist = await queryOne(
      'SELECT * FROM song_playlists WHERE instance_id = $1 AND id = $2',
      [req.instanceId, req.params.playlistId]
    );
    if (!playlist) return res.status(404).json({ error: 'Not found' });

    let spotifyId = req.body.spotify_playlist_id || playlist.spotify_playlist_id;
    if (!spotifyId && req.body.spotify_url) spotifyId = parseSpotifyUrl(req.body.spotify_url);
    if (!spotifyId) return res.status(400).json({ error: 'Spotify playlist id or url required' });

    const meta = await getPlaylistMeta(instance, spotifyId);
    const tracks = await getPlaylistTracks(instance, spotifyId);
    let imported = 0;
    for (const t of tracks) {
      await query(
        `INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name, artist_name, album_art)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (playlist_id, track_id) DO NOTHING`,
        [playlist.id, t.id, t.name, t.artists, t.album_art || null]
      );
      imported += 1;
    }
    if (meta?.name && !playlist.name) {
      await query('UPDATE song_playlists SET name = $3, spotify_playlist_id = $4 WHERE id = $1 AND instance_id = $2', [
        playlist.id,
        req.instanceId,
        meta.name,
        spotifyId
      ]);
    }
    res.json({ success: true, imported, total: tracks.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.post('/import-album', async (req, res) => {
  try {
    const instance = await loadInstance(req.instanceId);
    const { playlist_id, spotify_url } = req.body || {};
    if (!playlist_id || !spotify_url) return res.status(400).json({ error: 'playlist_id and spotify_url required' });
    const albumId = parseSpotifyUrl(spotify_url);
    if (!albumId) return res.status(400).json({ error: 'Invalid album URL' });
    const playlist = await queryOne(
      'SELECT * FROM song_playlists WHERE instance_id = $1 AND id = $2',
      [req.instanceId, playlist_id]
    );
    if (!playlist) return res.status(404).json({ error: 'Playlist not found' });
    await getAlbumMeta(instance, albumId);
    const tracks = await getAlbumTracks(instance, albumId);
    for (const t of tracks) {
      await query(
        `INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name, artist_name, album_art)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (playlist_id, track_id) DO NOTHING`,
        [playlist.id, t.id, t.name, t.artists, t.album_art || null]
      );
    }
    res.json({ success: true, imported: tracks.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.get('/requests', async (req, res) => {
  try {
    const status = req.query.status || 'pending';
    const rows = await queryMany(
      'SELECT * FROM song_list_requests WHERE instance_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 100',
      [req.instanceId, status]
    );
    res.json({ requests: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

admin.post('/requests/:id/:action', async (req, res) => {
  try {
    const action = req.params.action;
    if (!['approve', 'decline'].includes(action)) return res.status(400).json({ error: 'invalid action' });
    const newStatus = action === 'approve' ? 'approved' : 'declined';
    const row = await queryOne(
      'SELECT * FROM song_list_requests WHERE instance_id = $1 AND id = $2',
      [req.instanceId, req.params.id]
    );
    if (!row) return res.status(404).json({ error: 'Not found' });
    await query('UPDATE song_list_requests SET status = $3 WHERE instance_id = $1 AND id = $2', [
      req.instanceId,
      row.id,
      newStatus
    ]);

    if (action === 'approve') {
      let playlist = await queryOne(
        `SELECT id FROM song_playlists WHERE instance_id = $1 AND list_type = 'whitelist' ORDER BY created_at ASC LIMIT 1`,
        [req.instanceId]
      );
      if (!playlist) {
        playlist = await queryOne(
          `INSERT INTO song_playlists (instance_id, name, list_type) VALUES ($1, 'Approved requests', 'whitelist') RETURNING id`,
          [req.instanceId]
        );
      }
      await query(
        `INSERT INTO song_playlist_tracks (playlist_id, track_id, track_name, artist_name, album_art)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (playlist_id, track_id) DO NOTHING`,
        [playlist.id, row.track_id, row.track_name, row.artist_name, row.album_art]
      );
    }
    res.json({ success: true, status: newStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.adminRouter = admin;