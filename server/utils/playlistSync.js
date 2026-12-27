const { query } = require('../db/pool');
const { syncPlaylist } = require('./songLists');
const logger = require('./logger');

/** Periodically re-import playlists for which the host enabled auto_push. */
const AUTO_SYNC_MS = 10 * 60 * 1000;
const AUTO_SYNC_BATCH = 10;

const inFlight = new Set();
let timer = null;

async function syncDuePlaylists() {
  const cutoff = Math.floor(Date.now() / 1000) - AUTO_SYNC_MS / 1000;
  let rows;
  try {
    const result = await query(
      `SELECT sp.id AS playlist_pk, sp.instance_id, sp.list_type, sp.playlist_id,
              sp.playlist_name, sp.auto_push, sp.last_synced_at, sp.source_type, i.*
       FROM song_playlists sp
       JOIN instances i ON i.id = sp.instance_id
       WHERE sp.auto_push
         AND (sp.last_synced_at IS NULL OR sp.last_synced_at < $1)
         AND i.status = 'active'
       ORDER BY sp.last_synced_at ASC NULLS FIRST
       LIMIT ${AUTO_SYNC_BATCH}`,
      [cutoff]
    );
    rows = result.rows || [];
  } catch (err) {
    logger.error('playlist_auto_sync_query_failed', logger.errorFields(err));
    return;
  }

  for (const row of rows) {
    const id = String(row.playlist_pk);
    if (inFlight.has(id)) continue;
    inFlight.add(id);
    try {
      const playlistRow = {
        id,
        playlist_id: row.playlist_id,
        list_type: row.list_type,
        instance_id: row.instance_id,
        source_type: row.source_type || 'playlist'
      };
      const { trackCount } = await syncPlaylist(row, playlistRow);
      logger.info('playlist_auto_synced', {
        instanceId: row.instance_id,
        playlistRowId: id,
        playlistId: row.playlist_id,
        trackCount
      });
    } catch (err) {
      logger.warn('playlist_auto_sync_failed', {
        ...logger.errorFields(err),
        instanceId: row.instance_id,
        playlistRowId: id,
        playlistId: row.playlist_id
      });
    } finally {
      inFlight.delete(id);
    }
  }
}

function startPlaylistAutoSync() {
  if (timer) return timer;
  timer = setInterval(() => {
    syncDuePlaylists().catch((err) => {
      logger.error('playlist_auto_sync_unhandled', logger.errorFields(err));
    });
  }, AUTO_SYNC_MS);
  timer.unref?.();
  syncDuePlaylists().catch((err) => {
    logger.error('playlist_auto_sync_unhandled', logger.errorFields(err));
  });
  return timer;
}

module.exports = {
  AUTO_SYNC_MS,
  startPlaylistAutoSync,
  syncDuePlaylists
};