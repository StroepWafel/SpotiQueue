const express = require('express');
const { query } = require('../db/pool');
const { searchTracks, getTrack, parseSpotifyUrl } = require('../utils/spotify');
const {
  entryTableFor,
  trackStatus,
  listEntries,
  listPlaylistEntriesFor,
  addManual,
  importPlaylist,
  detectCollectionKind,
  syncPlaylist,
  removePlaylist,
  listPlaylists,
  getPlaylistRow,
  removeTrack,
  listRequests,
  getRequest,
  approveRequest,
  denyRequest,
  isWhitelistEnabled
} = require('../utils/songLists');
const logger = require('../utils/logger');
const { routeHandler } = require('../utils/routeHandler');

const router = express.Router({ mergeParams: true });

/** Accept a Spotify playlist/album id, URL, or spotify:playlist:/spotify:album: URI.
 *  @returns {{ id: string, kind: 'playlist'|'album'|null }} */
function parsePlaylistId(input) {
  const str = typeof input === 'string' ? input.trim() : '';
  if (!str) return null;
  if (str.startsWith('spotify:playlist:')) {
    return { kind: 'playlist', id: str.replace('spotify:playlist:', '').split('?')[0] };
  }
  if (str.startsWith('spotify:album:')) {
    return { kind: 'album', id: str.replace('spotify:album:', '').split('?')[0] };
  }
  try {
    const url = new URL(str);
    const parts = url.pathname.split('/');
    for (const kind of ['playlist', 'album']) {
      const idx = parts.indexOf(kind);
      if (idx !== -1 && parts[idx + 1]) {
        return { kind, id: parts[idx + 1].split('?')[0] };
      }
    }
  } catch {
    /* not a URL → treat as raw id */
  }
  return { kind: null, id: str.split('?')[0] };
}

function parseTrackParam(input) {
  const str = typeof input === 'string' ? input.trim() : '';
  if (!str) return null;
  const parsed = parseSpotifyUrl(str);
  return parsed || str.split('?')[0];
}

/* ---------------- Aggregated lists ---------------- */

router.get('/', async (req, res) => {
  try {
    const list = ['allow', 'deny'].includes(req.query.list) ? req.query.list : 'allow';
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const { entries, total } = await listEntries(req.instanceId, list, { q, page, limit });
    res.json({ list, entries, total, page, limit, has_more: page * limit < total });
  } catch (error) {
    logger.error('song_list_admin_list_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to load songs' });
  }
});

router.get('/check', async (req, res) => {
  try {
    const trackId = parseTrackParam(req.query.track_id || req.query.url || req.query.id);
    if (!trackId) return res.status(400).json({ error: 'Track ID or URL required' });
    const status = await trackStatus(req.instanceId, trackId);
    res.json({ track_id: trackId, ...status });
  } catch (error) {
    logger.error('song_list_admin_check_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to check track' });
  }
});

router.post('/search', async (req, res) => {
  try {
    const query = req.body?.query;
    if (typeof query !== 'string' || !query.trim()) return res.status(400).json({ error: 'Search query required' });
    const tracks = await searchTracks(req.instance, query, 15);
    const withStatus = await Promise.all(
      tracks.map(async (t) => ({ ...t, ...(await trackStatus(req.instanceId, t.id)) }))
    );
    res.json({ tracks: withStatus });
  } catch (error) {
    logger.error('song_list_admin_search_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: error.message || 'Failed to search tracks' });
  }
});

router.post('/', async (req, res) => {
  try {
    const list = req.body.list === 'deny' ? 'deny' : 'allow';
    const trackId = parseTrackParam(req.body.track_id || req.body.track_url);
    if (!trackId) return res.status(400).json({ error: 'Track ID or URL required' });

    let track;
    try {
      track = await getTrack(req.instance, trackId);
    } catch (error) {
      return res.status(400).json({ error: 'Could not find that song on Spotify.' });
    }

    const { added } = await addManual(req.instanceId, list, track, { reason: typeof req.body.reason === 'string' ? req.body.reason.slice(0, 500) || null : null });
    logger.info('song_list_manual_added', {
      ...logger.requestFields(req),
      list,
      trackId
    });
    res.json({ success: added, message: added ? 'Song added.' : 'Song was already on that list.' });
  } catch (error) {
    logger.error('song_list_admin_add_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to add song' });
  }
});

router.get('/whitelist/enabled', routeHandler('song_list_whitelist_enabled_error', 'Failed to load whitelist setting', async (req, res) => {
  res.json({ enabled: await isWhitelistEnabled(req.instanceId) });
}));

/* ---------------- Playlists ---------------- */

router.get('/playlists', async (req, res) => {
  try {
    const list = req.query.list === 'deny' ? 'deny' : 'allow';
    const playlists = await listPlaylists(req.instanceId, list);
    res.json({ list, playlists });
  } catch (error) {
    logger.error('song_list_admin_playlists_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to load playlists' });
  }
});

router.post('/playlists', async (req, res) => {
  try {
    const list = req.body.list_type === 'deny' ? 'deny' : 'allow';
    const parsed = parsePlaylistId(req.body.playlist_id || req.body.playlist_url);
    if (!parsed) return res.status(400).json({ error: 'Playlist or album ID or URL required' });

    const wantAutoPush = req.body.auto_push === true;
    const kind = parsed.kind || (await detectCollectionKind(req.instance, parsed.id));
    const { playlist, trackCount } = await importPlaylist(req.instance, list, parsed.id, {
      autoPush: wantAutoPush,
      kind
    });
    logger.info('song_playlist_imported', {
      ...logger.requestFields(req),
      list,
      playlistId: parsed.id,
      kind,
      autoPush: wantAutoPush,
      trackCount
    });
    res.json({ success: true, playlist, track_count: trackCount, message: `Imported ${trackCount} songs.` });
  } catch (error) {
    const status = error.status || (error.code === 'playlist_not_public' || error.code === 'album_not_found' || error.code === 'playlist_not_found' ? 400 : 500);
    logger.warn('song_playlist_import_failed', {
      ...logger.requestFields(req),
      ...logger.errorFields(error)
    });
    res.status(status).json({ error: error.message || 'Failed to import playlist' });
  }
});

router.patch('/playlists/:id', async (req, res) => {
  try {
    const playlistRow = await getPlaylistRow(req.instanceId, req.params.id, null);
    if (!playlistRow) return res.status(404).json({ error: 'Playlist not found' });

    const autoPush = req.body.auto_push === true;
    await query('UPDATE song_playlists SET auto_push = $2 WHERE id = $1', [playlistRow.id, autoPush]);
    logger.info('song_playlist_auto_push_set', {
      ...logger.requestFields(req),
      playlistRowId: playlistRow.id,
      autoPush
    });
    res.json({ success: true, auto_push: autoPush });
  } catch (error) {
    logger.error('song_playlist_update_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to update playlist' });
  }
});

router.post('/playlists/:id/sync', async (req, res) => {
  try {
    const playlistRow = await getPlaylistRow(req.instanceId, req.params.id, null);
    if (!playlistRow) return res.status(404).json({ error: 'Playlist not found' });
    const { trackCount } = await syncPlaylist(req.instance, playlistRow);
    logger.info('song_playlist_synced', {
      ...logger.requestFields(req),
      playlistRowId: playlistRow.id,
      trackCount
    });
    res.json({ success: true, track_count: trackCount, message: `Synced ${trackCount} songs.` });
  } catch (error) {
    logger.error('song_playlist_sync_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(error.message?.includes('public') ? 400 : 500).json({ error: error.message || 'Failed to sync playlist' });
  }
});

router.delete('/playlists/:id', async (req, res) => {
  try {
    const playlistRow = await getPlaylistRow(req.instanceId, req.params.id, null);
    if (!playlistRow) return res.status(404).json({ error: 'Playlist not found' });
    await removePlaylist(req.instanceId, playlistRow.id);
    logger.info('song_playlist_removed', { ...logger.requestFields(req), playlistRowId: playlistRow.id });
    res.json({ success: true, message: 'Playlist removed' });
  } catch (error) {
    logger.error('song_playlist_delete_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to remove playlist' });
  }
});

router.get('/playlists/:id/songs', async (req, res) => {
  try {
    const playlistRow = await getPlaylistRow(req.instanceId, req.params.id, null);
    if (!playlistRow) return res.status(404).json({ error: 'Playlist not found' });
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const { entries, total } = await listPlaylistEntriesFor(req.instanceId, playlistRow, { page, limit });
    res.json({ playlist: playlistRow, entries, total, page, limit, has_more: page * limit < total });
  } catch (error) {
    logger.error('song_playlist_songs_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to load playlist songs' });
  }
});

/** Remove one membership row (this playlist's copy), other sources keep the song. */
router.delete('/playlists/:id/songs/:trackId', async (req, res) => {
  try {
    const playlistRow = await getPlaylistRow(req.instanceId, req.params.id, null);
    if (!playlistRow) return res.status(404).json({ error: 'Playlist not found' });
    const trackId = parseTrackParam(req.params.trackId);
    if (!trackId) return res.status(400).json({ error: 'Track ID required' });
    await query(
      `DELETE FROM ${entryTableFor(playlistRow.list_type)} WHERE instance_id = $1 AND playlist_id = $2 AND track_id = $3`,
      [req.instanceId, playlistRow.id, trackId]
    );
    logger.info('song_playlist_membership_removed', {
      ...logger.requestFields(req),
      playlistRowId: playlistRow.id,
      trackId
    });
    res.json({ success: true, message: 'Song removed from this playlist.' });
  } catch (error) {
    logger.error('song_playlist_membership_remove_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to remove song from playlist' });
  }
});

/* ---------------- Guest requests ---------------- */

/** Remove the whole track from a list (all memberships). Defined after playlist routes
 *  so `DELETE /playlists/:id` is not swallowed by `:list/:trackId`. */
router.delete('/:list/:trackId', async (req, res) => {
  try {
    if (!['allow', 'deny'].includes(req.params.list)) {
      return res.status(404).json({ error: 'Not found' });
    }
    const list = req.params.list;
    const trackId = parseTrackParam(req.params.trackId);
    if (!trackId) return res.status(400).json({ error: 'Track ID required' });
    await removeTrack(req.instanceId, list, trackId);
    logger.info('song_list_removed', { ...logger.requestFields(req), list, trackId });
    res.json({ success: true, message: 'Track removed from list' });
  } catch (error) {
    logger.error('song_list_admin_remove_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to remove track' });
  }
});

router.get('/requests', async (req, res) => {
  try {
    const status = ['pending', 'approved', 'denied'].includes(req.query.status)
      ? req.query.status
      : 'pending';
    const requests = await listRequests(req.instanceId, status);
    res.json({ requests });
  } catch (error) {
    logger.error('song_requests_list_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to load requests' });
  }
});

router.post('/requests/:id/approve', async (req, res) => {
  try {
    const request = await getRequest(req.instanceId, req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Request already processed' });
    await approveRequest(req.instanceId, request);
    logger.info('guest_song_request_approved', {
      ...logger.requestFields(req),
      requestId: request.id,
      trackId: request.track_id
    });
    res.json({ success: true, message: 'Request approved and song added to the allowlist.' });
  } catch (error) {
    logger.error('song_request_approve_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to approve request' });
  }
});

router.post('/requests/:id/deny', async (req, res) => {
  try {
    const request = await getRequest(req.instanceId, req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Request already processed' });
    await denyRequest(req.instanceId, request.id);
    logger.info('guest_song_request_denied', { ...logger.requestFields(req), requestId: request.id });
    res.json({ success: true, message: 'Request denied.' });
  } catch (error) {
    logger.error('song_request_deny_error', { ...logger.requestFields(req), ...logger.errorFields(error) });
    res.status(500).json({ error: 'Failed to deny request' });
  }
});

module.exports = router;
