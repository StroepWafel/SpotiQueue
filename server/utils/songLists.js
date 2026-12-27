const { query, queryOne, queryMany } = require('../db/pool');
const { parseSpotifyUrl } = require('./spotify');
const { getConfig } = require('./config');

async function isSongWhitelistEnabled(instanceId) {
  return (await getConfig(instanceId, 'song_whitelist_enabled')) === 'true';
}

async function isSongBlacklistEnabled(instanceId) {
  return (await getConfig(instanceId, 'song_blacklist_enabled')) !== 'false';
}

async function isTrackOnList(instanceId, listType, trackId) {
  const row = await queryOne(
    `SELECT 1 AS ok FROM song_playlist_tracks t
     JOIN song_playlists p ON p.id = t.playlist_id
     WHERE p.instance_id = $1 AND p.list_type = $2 AND t.track_id = $3
     LIMIT 1`,
    [instanceId, listType, trackId]
  );
  return !!row;
}

async function isTrackAllowedBySongLists(instanceId, trackId) {
  if (await isSongBlacklistEnabled(instanceId)) {
    if (await isTrackOnList(instanceId, 'blacklist', trackId)) {
      return { allowed: false, reason: 'blacklist' };
    }
  }
  if (await isSongWhitelistEnabled(instanceId)) {
    const onWhitelist = await isTrackOnList(instanceId, 'whitelist', trackId);
    if (!onWhitelist) {
      return { allowed: false, reason: 'whitelist' };
    }
  }
  return { allowed: true };
}

async function filterSearchTrackIds(instanceId, trackIds) {
  if (!trackIds.length) return trackIds;
  const whitelistOn = await isSongWhitelistEnabled(instanceId);
  const blacklistOn = await isSongBlacklistEnabled(instanceId);
  if (!whitelistOn && !blacklistOn) return trackIds;

  let allowed = new Set(trackIds);
  if (blacklistOn) {
    const blocked = await queryMany(
      `SELECT t.track_id FROM song_playlist_tracks t
       JOIN song_playlists p ON p.id = t.playlist_id
       WHERE p.instance_id = $1 AND p.list_type = 'blacklist' AND t.track_id = ANY($2::text[])`,
      [instanceId, trackIds]
    );
    const blockedSet = new Set(blocked.map((r) => r.track_id));
    allowed = new Set([...allowed].filter((id) => !blockedSet.has(id)));
  }
  if (whitelistOn) {
    const white = await queryMany(
      `SELECT t.track_id FROM song_playlist_tracks t
       JOIN song_playlists p ON p.id = t.playlist_id
       WHERE p.instance_id = $1 AND p.list_type = 'whitelist' AND t.track_id = ANY($2::text[])`,
      [instanceId, trackIds]
    );
    const whiteSet = new Set(white.map((r) => r.track_id));
    allowed = new Set([...allowed].filter((id) => whiteSet.has(id)));
  }
  return [...allowed];
}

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

async function isBanned(instanceId, trackId) {
  if (await isTrackOnList(instanceId, 'blacklist', trackId)) return true;
  return !!(await queryOne('SELECT 1 FROM banned_tracks WHERE instance_id = $1 AND track_id = $2', [instanceId, trackId]));
}

async function rejectIfTrackBanned(instanceId, trackId) {
  if (!(await isSongBlacklistEnabled(instanceId))) return null;
  if (!(await isBanned(instanceId, trackId))) return null;
  return { error: 'This song is not allowed.', code: 'track_banned' };
}

async function filterBannedFromGuestSearch(instanceId, tracks) {
  if (!(await isSongBlacklistEnabled(instanceId))) return tracks;
  const out = [];
  for (const t of tracks) if (!(await isBanned(instanceId, t.id))) out.push(t);
  return out;
}

async function searchWhitelistedTracks(instanceId, q, limit) {
  const rows = await queryMany(
    `SELECT DISTINCT ON (t.track_id) t.track_id AS id, t.track_name AS name, t.artist_name AS artists, t.album_art
     FROM song_playlist_tracks t JOIN song_playlists p ON p.id = t.playlist_id
     WHERE p.instance_id = $1 AND p.list_type = 'whitelist' AND (t.track_name ILIKE $2 OR t.artist_name ILIKE $2)
     LIMIT $3`,
    [instanceId, `%${q.trim()}%`, limit]
  );
  return rows;
}

async function upsertManualBan(instanceId, { trackId, reason }) {
  await query(
    `INSERT INTO banned_tracks (instance_id, track_id, reason) VALUES ($1, $2, $3)
     ON CONFLICT (instance_id, track_id) DO NOTHING`,
    [instanceId, trackId, reason || null]
  );
}

module.exports = {
  normalizeSpotifyTrackId,
  isWhitelistEnabled: isSongWhitelistEnabled,
  isAllowed: (instanceId, trackId) => isTrackOnList(instanceId, 'whitelist', trackId),
  rejectIfTrackBanned,
  filterBannedFromGuestSearch,
  searchWhitelistedTracks,
  upsertManualBan,
  isSongWhitelistEnabled,
  isSongBlacklistEnabled,
  isTrackAllowedBySongLists,
  filterSearchTrackIds,
  isTrackOnList
};