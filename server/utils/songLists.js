const { query, queryOne, getPool } = require('../db/pool');
const { getConfig } = require('./config');
const {
  getPlaylistMeta,
  getPlaylistTracks,
  getAlbumMeta,
  getAlbumTracks,
  parseSpotifyUrl
} = require('./spotify');

function parseInstanceConfigBool(value, { defaultWhenUnset = false } = {}) {
  if (value === null || value === undefined) return defaultWhenUnset;
  const s = String(value).trim().toLowerCase();
  if (!s) return defaultWhenUnset;
  if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
  if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  return defaultWhenUnset;
}

/** Canonical Spotify track id for list membership and enforcement checks. */
function normalizeSpotifyTrackId(trackId) {
  if (trackId == null) return '';
  const raw = String(trackId).trim();
  if (!raw) return '';
  const parsed = parseSpotifyUrl(raw);
  if (parsed) return String(parsed).trim();
  if (/^spotify:track:/i.test(raw)) {
    return raw.replace(/^spotify:track:/i, '').split('?')[0].trim();
  }
  return raw.split('?')[0].trim();
}

/**
 * Shared allowlist / banlist logic. "allow" = whitelisted_tracks, "deny" = banned_tracks.
 * Storage is membership rows: the same track may appear many times, once per source
 * (manual / request / each imported playlist).
 */

function entryTableFor(list) {
  return list === 'deny' ? 'banned_tracks' : 'whitelisted_tracks';
}

function isListType(list) {
  return list === 'allow' || list === 'deny';
}

async function isWhitelistEnabled(instanceId) {
  return (await getConfig(instanceId, 'song_whitelist_enabled')) === 'true';
}

async function isBlacklistEnabled(instanceId) {
  return parseInstanceConfigBool(await getConfig(instanceId, 'song_blacklist_enabled'), {
    defaultWhenUnset: true
  });
}

async function legacySongListsVisible(instanceId) {
  return (await getConfig(instanceId, 'song_lists_visible')) !== 'false';
}

async function isSongListVisibleToGuests(instanceId, list) {
  const legacy = await legacySongListsVisible(instanceId);
  if (list === 'deny') {
    const v = await getConfig(instanceId, 'song_blacklist_visible');
    if (v === null || v === undefined) return legacy;
    return v !== 'false';
  }
  const v = await getConfig(instanceId, 'song_whitelist_visible');
  if (v === null || v === undefined) return legacy;
  return v !== 'false';
}

async function isAnySongListVisibleToGuests(instanceId) {
  const [allow, deny] = await Promise.all([
    isSongListVisibleToGuests(instanceId, 'allow'),
    isSongListVisibleToGuests(instanceId, 'deny')
  ]);
  return allow || deny;
}

async function rejectIfTrackBanned(instanceId, trackId) {
  if (!(await isBlacklistEnabled(instanceId))) return null;
  if (!(await isBanned(instanceId, trackId))) return null;
  return { error: 'This song is not allowed.', code: 'track_banned' };
}

async function isAllowed(instanceId, trackId) {
  const id = normalizeSpotifyTrackId(trackId);
  if (!id) return false;
  const row = await queryOne(
    `SELECT 1 FROM whitelisted_tracks
     WHERE instance_id = $1
       AND (track_id = $2 OR track_id = $3 OR TRIM(track_id) = $2)
     LIMIT 1`,
    [instanceId, id, `spotify:track:${id}`]
  );
  return !!row;
}

async function isBanned(instanceId, trackId) {
  const id = normalizeSpotifyTrackId(trackId);
  if (!id) return false;
  const row = await queryOne(
    `SELECT 1 FROM banned_tracks
     WHERE instance_id = $1
       AND (track_id = $2 OR track_id = $3 OR TRIM(track_id) = $2)
     LIMIT 1`,
    [instanceId, id, `spotify:track:${id}`]
  );
  return !!row;
}

/** Pure filter for guest search (unit-tested). */
function filterOutBannedTracks(tracks, bannedIdSet) {
  if (!bannedIdSet?.size) return tracks;
  return tracks.filter((t) => {
    if (!t?.id) return false;
    const id = normalizeSpotifyTrackId(t.id);
    return !bannedIdSet.has(t.id) && !bannedIdSet.has(id);
  });
}

/** Map a whitelist DB row to the guest search track shape. */
function mapWhitelistRowToSearchTrack(row) {
  const id = normalizeSpotifyTrackId(row?.track_id);
  if (!id) return null;
  return {
    id,
    name: row.track_name || 'Unknown',
    artists: row.artist_name || '',
    album: '',
    album_art: row.album_art || null,
    duration_ms: null,
    uri: `spotify:track:${id}`,
    explicit: false
  };
}

async function bannedTrackIdSetFor(instanceId, trackIds) {
  const ids = [...new Set((trackIds || []).map(normalizeSpotifyTrackId).filter(Boolean))];
  if (!ids.length) return new Set();
  const result = await query(
    `SELECT DISTINCT track_id FROM banned_tracks
     WHERE instance_id = $1
       AND (
         track_id = ANY($2::text[])
         OR REPLACE(LOWER(track_id), 'spotify:track:', '') = ANY($2::text[])
       )`,
    [instanceId, ids]
  );
  const set = new Set();
  for (const row of result.rows || []) {
    set.add(row.track_id);
    const normalized = normalizeSpotifyTrackId(row.track_id);
    if (normalized) set.add(normalized);
  }
  return set;
}

/** Remove banlist tracks from Spotify search hits when blacklist enforcement is on. */
async function filterBannedFromGuestSearch(instanceId, tracks) {
  if (!(await isBlacklistEnabled(instanceId))) return tracks;
  const banned = await bannedTrackIdSetFor(
    instanceId,
    (tracks || []).map((t) => t.id)
  );
  return filterOutBannedTracks(tracks, banned);
}

/**
 * When whitelist enforcement is on, guest search queries the allowlist instead of Spotify
 * so results are only queueable tracks (name/artist match, or exact track id / URI).
 */
async function searchWhitelistedTracks(instanceId, queryStr, limit = 10) {
  const cleanQ = String(queryStr || '').trim().slice(0, 200);
  if (!cleanQ) return [];
  const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
  const asId = normalizeSpotifyTrackId(cleanQ);
  const result = await query(
    `SELECT wt.track_id,
            MAX(wt.track_name) AS track_name,
            MAX(wt.artist_name) AS artist_name,
            MAX(wt.album_art) AS album_art,
            MAX(wt.created_at) AS last_added
     FROM whitelisted_tracks wt
     WHERE wt.instance_id = $1
       AND (
         wt.track_name ILIKE '%' || $2 || '%'
         OR wt.artist_name ILIKE '%' || $2 || '%'
         OR ($3 <> '' AND (
           wt.track_id = $3
           OR wt.track_id = $4
           OR REPLACE(LOWER(wt.track_id), 'spotify:track:', '') = $3
         ))
       )
     GROUP BY wt.track_id
     ORDER BY last_added DESC NULLS LAST
     LIMIT $5`,
    [instanceId, cleanQ, asId, asId ? `spotify:track:${asId}` : '', lim]
  );
  return (result.rows || []).map(mapWhitelistRowToSearchTrack).filter(Boolean);
}

/** Existence per list, for the admin "check a song" tester + search badges. */
async function trackStatus(instanceId, trackId) {
  const [allowed, banned] = await Promise.all([
    isAllowed(instanceId, trackId),
    isBanned(instanceId, trackId)
  ]);
  return { whitelisted: allowed, banned };
}

/**
 * Aggregated one-row-per-track list (admin "All songs" + guest page).
 * @returns {Promise<{ entries: object[], total: number }>}
 */
async function listEntries(instanceId, list, { q = '', page = 1, limit = 50 } = {}) {
  if (!isListType(list)) return { entries: [], total: 0 };
  const table = entryTableFor(list);
  const otherTable = list === 'allow' ? 'banned_tracks' : 'whitelisted_tracks';
  const cleanQ = String(q || '').trim().slice(0, 200);
  const offset = Math.max(0, (parseInt(page, 10) || 1) - 1) * limit;
  const result = await query(
    `WITH agg AS (
       SELECT wt.track_id,
              MAX(wt.track_name) AS track_name,
              MAX(wt.artist_name) AS artist_name,
              MAX(wt.album_art) AS album_art,
              bool_or(wt.source = 'manual') AS manual,
              bool_or(wt.source = 'request') AS request,
              COALESCE(string_agg(DISTINCT sp.playlist_name, ', ' ORDER BY sp.playlist_name), '') AS playlists,
              MAX(wt.created_at) AS last_added
       FROM ${table} wt
       LEFT JOIN song_playlists sp ON sp.id = wt.playlist_id AND sp.instance_id = wt.instance_id
       WHERE wt.instance_id = $1
         AND ($2 = '' OR wt.track_name ILIKE '%' || $2 || '%' OR wt.artist_name ILIKE '%' || $2 || '%')
       GROUP BY wt.track_id
     )
     SELECT agg.*,
            EXISTS (SELECT 1 FROM ${otherTable} ot WHERE ot.instance_id = $1 AND ot.track_id = agg.track_id) AS in_other_list,
            COUNT(*) OVER() AS total
     FROM agg
     ORDER BY last_added DESC NULLS LAST, agg.track_id
     LIMIT $3 OFFSET $4`,
    [instanceId, cleanQ, limit, offset]
  );
  const rows = result.rows || [];
  return {
    entries: rows.map((r) => ({
      track_id: r.track_id,
      track_name: r.track_name,
      artist_name: r.artist_name,
      album_art: r.album_art,
      manual: !!r.manual,
      request: !!r.request,
      playlists: r.playlists || '',
      last_added: r.last_added,
      in_other_list: !!r.in_other_list
    })),
    total: rows[0]?.total ? Number(rows[0].total) : 0
  };
}

/** Membership rows of one imported playlist. */
async function listPlaylistEntriesFor(instanceId, playlistRow, { page = 1, limit = 50 } = {}) {
  const table = entryTableFor(playlistRow.list_type);
  const offset = Math.max(0, (parseInt(page, 10) || 1) - 1) * limit;
  const rows = await query(
    `SELECT wt.track_id, wt.track_name, wt.artist_name, wt.album_art, wt.created_at
     FROM ${table} wt
     WHERE wt.instance_id = $1 AND wt.playlist_id = $2
     ORDER BY wt.created_at DESC
     LIMIT $3 OFFSET $4`, [instanceId, playlistRow.id, limit, offset]
  );
  const count = await queryOne(
    `SELECT COUNT(*)::int AS total FROM ${table} WHERE instance_id = $1 AND playlist_id = $2`,
    [instanceId, playlistRow.id]
  );
  return { entries: rows.rows || [], total: Number(count?.total || 0) };
}

/**
 * Manual ban row with metadata (live queue / prequeue moderation). Inserts if missing,
 * then backfills track_name / artist_name / album_art when an older row only had track_id.
 */
async function upsertManualBan(instanceId, { trackId, trackName, artistName, albumArt, reason }) {
  const id = normalizeSpotifyTrackId(trackId);
  if (!id) return null;
  const name = trackName != null ? String(trackName).trim() : '';
  const artist = artistName != null ? String(artistName).trim() : '';
  const art = albumArt != null ? String(albumArt).trim() : null;
  const why = reason != null ? String(reason).trim() : '';

  await query(
    `INSERT INTO banned_tracks (instance_id, track_id, track_name, artist_name, album_art, reason, source)
     SELECT $1, $2, $3, $4, $5, $6, 'manual'
     WHERE NOT EXISTS (
       SELECT 1 FROM banned_tracks
       WHERE instance_id = $1 AND track_id = $2 AND source = 'manual'
     )`,
    [instanceId, id, name || null, artist || null, art || null, why || null]
  );
  await query(
    `UPDATE banned_tracks
     SET track_name = COALESCE(NULLIF($3, ''), track_name),
         artist_name = COALESCE(NULLIF($4, ''), artist_name),
         album_art = COALESCE($5, album_art),
         reason = COALESCE(NULLIF($6, ''), reason)
     WHERE instance_id = $1 AND track_id = $2 AND source = 'manual'`,
    [instanceId, id, name, artist, art, why]
  );
  return id;
}

/**
 * Manual add/ban. Creates one manual membership; skips when a manual row already
 * exists (idempotent). Keeps playlist rows intact.
 * @returns {Promise<{ added: boolean }>}
 */
async function addManual(instanceId, list, track, { reason } = {}) {
  const table = entryTableFor(list);
  const withReason = list === 'deny';
  const columns = withReason
    ? '(instance_id, track_id, track_name, artist_name, album_art, source, reason)'
    : '(instance_id, track_id, track_name, artist_name, album_art, source)';
  const selectValues = withReason
    ? "SELECT $1, $2, $3, $4, $5, 'manual', $6"
    : "SELECT $1, $2, $3, $4, $5, 'manual'";
  const result = await query(
    `INSERT INTO ${table} ${columns}
     ${selectValues}
     WHERE NOT EXISTS (
       SELECT 1 FROM ${table} WHERE instance_id = $1 AND track_id = $2 AND source = 'manual'
     )`,
    withReason
      ? [
          instanceId,
          normalizeSpotifyTrackId(track.id),
          track.name || null,
          track.artists || null,
          track.album_art || null,
          reason || null
        ]
      : [
          instanceId,
          normalizeSpotifyTrackId(track.id),
          track.name || null,
          track.artists || null,
          track.album_art || null
        ]
  );
  return { added: result.rowCount > 0 };
}

/**
 * Wipe a playlist's membership rows and repopulate from the given tracks.
 * Spotify playlist is the source of truth for its own rows only. Runs in a transaction.
 */
async function replacePlaylistRows(instanceId, playlistRow, tracks) {
  const table = entryTableFor(playlistRow.list_type);
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM ${table} WHERE instance_id = $1 AND playlist_id = $2`, [
      instanceId,
      playlistRow.id
    ]);
    if (tracks.length > 0) {
      const values = [];
      const params = [];
      let p = 1;
      for (const t of tracks) {
        values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
        params.push(instanceId, t.id, t.name || null, t.artists || null, t.album_art || null, playlistRow.id, 'playlist');
      }
      await client.query(
        `INSERT INTO ${table} (instance_id, track_id, track_name, artist_name, album_art, playlist_id, source)
         VALUES ${values.join(', ')}`,
        params
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Validate a public playlist/album and add/refresh it for the instance.
 * @returns {Promise<{ playlist: object, trackCount: number }>}
 */
async function importPlaylist(instance, list, spotifyId, { autoPush = false, kind = 'playlist' } = {}) {
  if (!isListType(list)) {
    const err = new Error('Invalid list type');
    err.status = 400;
    throw err;
  }
  const isAlbum = kind === 'album';
  const meta = isAlbum
    ? await getAlbumMeta(instance, spotifyId)
    : await getPlaylistMeta(instance, spotifyId);
  const row = await queryOne(
    `INSERT INTO song_playlists (instance_id, list_type, playlist_id, playlist_name, auto_push, last_synced_at, source_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (instance_id, list_type, playlist_id)
     DO UPDATE SET playlist_name = EXCLUDED.playlist_name,
                   auto_push = EXCLUDED.auto_push,
                   last_synced_at = EXCLUDED.last_synced_at,
                   source_type = EXCLUDED.source_type
     RETURNING *`,
    [instance.id, list, meta.id, meta.name, !!autoPush, Math.floor(Date.now() / 1000), kind]
  );
  const tracks = isAlbum
    ? await getAlbumTracks(instance, meta.id)
    : await getPlaylistTracks(instance, meta.id);
  await replacePlaylistRows(instance.id, row, tracks);
  return { playlist: row, trackCount: tracks.length };
}

/** When the input has no playlist:/album: hint, probe Spotify to decide the kind. */
async function detectCollectionKind(instance, spotifyId) {
  try {
    await getPlaylistMeta(instance, spotifyId);
    return 'playlist';
  } catch (error) {
    if (error.code === 'playlist_not_found') return 'album';
    throw error;
  }
}

/**
 * Re-sync one imported source (auto-runner + "Sync now").
 * @returns {Promise<{ trackCount: number }>}
 */
async function syncPlaylist(instance, playlistRow) {
  const tracks = playlistRow.source_type === 'album'
    ? await getAlbumTracks(instance, playlistRow.playlist_id)
    : await getPlaylistTracks(instance, playlistRow.playlist_id);
  await replacePlaylistRows(instance.id, playlistRow, tracks);
  await query(
    'UPDATE song_playlists SET last_synced_at = $2 WHERE id = $1',
    [playlistRow.id, Math.floor(Date.now() / 1000)]
  );
  return { trackCount: tracks.length };
}

async function removePlaylist(instanceId, playlistDbId) {
  await query('DELETE FROM song_playlists WHERE id = $1 AND instance_id = $2', [
    playlistDbId,
    instanceId
  ]);
}

async function listPlaylists(instanceId, list) {
  if (!isListType(list)) return [];
  const table = entryTableFor(list);
  const rows = await query(
    `SELECT sp.*, (SELECT COUNT(*)::int FROM ${table} wt WHERE wt.playlist_id = sp.id) AS song_count
     FROM song_playlists sp
     WHERE sp.instance_id = $1 AND sp.list_type = $2
     ORDER BY sp.created_at DESC`,
    [instanceId, list]
  );
  return rows.rows || [];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getPlaylistRow(instanceId, playlistDbId, list) {
  if (!UUID_RE.test(String(playlistDbId))) return null;
  if (list) {
    return queryOne(
      'SELECT * FROM song_playlists WHERE id = $1 AND instance_id = $2 AND list_type = $3',
      [playlistDbId, instanceId, list]
    );
  }
  return queryOne(
    'SELECT * FROM song_playlists WHERE id = $1 AND instance_id = $2',
    [playlistDbId, instanceId]
  );
}

/** Remove the whole track from a list (all memberships: manual, request, playlists). */
async function removeTrack(instanceId, list, trackId) {
  const table = entryTableFor(list);
  await query(`DELETE FROM ${table} WHERE instance_id = $1 AND track_id = $2`, [
    instanceId,
    trackId
  ]);
}

/* ------------------------- Guest song requests ------------------------- */

async function createRequest(instanceId, fingerprintId, requestedBy, track) {
  const existing = await queryOne(
    `SELECT id FROM guest_song_requests
     WHERE instance_id = $1 AND track_id = $2 AND status = 'pending'
       AND (fingerprint_id = $3 OR ($3::text IS NULL AND fingerprint_id IS NULL))`,
    [instanceId, track.id, fingerprintId || null]
  );
  if (existing) return { ok: false, duplicate: true };
  await query(
    `INSERT INTO guest_song_requests
       (instance_id, track_id, track_name, artist_name, album_art, fingerprint_id, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [instanceId, track.id, track.name || null, track.artists || null, track.album_art || null, fingerprintId || null, requestedBy || null]
  );
  return { ok: true };
}

async function listRequests(instanceId, status = 'pending') {
  const rows = await query(
    `SELECT * FROM guest_song_requests
     WHERE instance_id = $1 AND status = $2
     ORDER BY created_at DESC
     LIMIT 200`,
    [instanceId, status]
  );
  return rows.rows || [];
}

async function getRequest(instanceId, requestId) {
  if (!UUID_RE.test(String(requestId))) return null;
  return queryOne(
    'SELECT * FROM guest_song_requests WHERE id = $1 AND instance_id = $2',
    [requestId, instanceId]
  );
}

/** Approve → add a request membership to the whitelist; resolve the request. */
async function approveRequest(instanceId, request) {
  await query(
    `INSERT INTO whitelisted_tracks (instance_id, track_id, track_name, artist_name, album_art, source)
     SELECT $1, $2, $3, $4, $5, 'request'
     WHERE NOT EXISTS (
       SELECT 1 FROM whitelisted_tracks WHERE instance_id = $1 AND track_id = $2 AND source = 'request'
     )`,
    [instanceId, request.track_id, request.track_name, request.artist_name, request.album_art]
  );
  await query(
    `DELETE FROM banned_tracks WHERE instance_id = $1 AND track_id = $2`,
    [instanceId, request.track_id]
  );
  await query(
    `UPDATE guest_song_requests SET status = 'approved', resolved_at = $2 WHERE id = $1`,
    [request.id, Math.floor(Date.now() / 1000)]
  );
}

async function denyRequest(instanceId, requestId) {
  await query(
    `UPDATE guest_song_requests SET status = 'denied', resolved_at = $2
     WHERE id = $1`,
    [requestId, Math.floor(Date.now() / 1000)]
  );
}

module.exports = {
  entryTableFor,
  isListType,
  normalizeSpotifyTrackId,
  parseInstanceConfigBool,
  isWhitelistEnabled,
  isBlacklistEnabled,
  isSongListVisibleToGuests,
  isAnySongListVisibleToGuests,
  rejectIfTrackBanned,
  isAllowed,
  isBanned,
  filterOutBannedTracks,
  mapWhitelistRowToSearchTrack,
  filterBannedFromGuestSearch,
  searchWhitelistedTracks,
  trackStatus,
  listEntries,
  listPlaylistEntriesFor,
  upsertManualBan,
  addManual,
  replacePlaylistRows,
  importPlaylist,
  detectCollectionKind,
  syncPlaylist,
  removePlaylist,
  listPlaylists,
  getPlaylistRow,
  removeTrack,
  createRequest,
  listRequests,
  getRequest,
  approveRequest,
  denyRequest
};