const { queryOne, queryMany } = require('../db/pool');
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

module.exports = {
  isSongWhitelistEnabled,
  isSongBlacklistEnabled,
  isTrackAllowedBySongLists,
  filterSearchTrackIds,
  isTrackOnList
};