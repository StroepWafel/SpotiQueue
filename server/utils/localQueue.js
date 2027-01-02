/**
 * SpotiQueue-owned ordered queue + playback handoff to Spotify.
 */
const { query, queryOne } = require('../db/pool');
const {
  getNowPlaying,
  addToQueue,
  startPlayback,
  skipToNext,
  getQueue,
  isNoActiveDeviceError,
  clearTokenCache,
  clearPlayerCaches
} = require('./spotify');
const { getConfig } = require('./config');
const { spotifyStateFromError, spotifyMessage } = require('./spotifyAvailability');
const logger = require('./logger');

const HANDOFF_LEAD_MS = 10_000;
/** Clear Starting soon if Spotify has moved on (must exceed HANDOFF_LEAD_MS). */
const HANDOFF_STALE_MS = 20_000;
/** Statuses that charge songs-before-cooldown. */
const COOLDOWN_CHARGE_STATUSES = ['success', 'declined', 'prequeue_declined'];

function invalidateQueueCache(cacheMap, instanceId) {
  if (cacheMap) cacheMap.delete(instanceId);
}

async function nextHomePosition(instanceId) {
  const row = await queryOne(
    `SELECT COALESCE(MAX(home_position), 0) + 1 AS next
     FROM queue_items
     WHERE instance_id = $1 AND status IN ('pending', 'handed_off', 'playing')`,
    [instanceId]
  );
  return row?.next || 1;
}

/**
 * Effective sort key among pending: home_position - vote_steps (lower sooner).
 */
function voteStepsFromScore(score, { firstThreshold, growth, maxSteps }) {
  const abs = Math.abs(score);
  if (!Number.isFinite(abs) || abs < firstThreshold || maxSteps < 1) return 0;
  let steps = 0;
  for (let n = 1; n <= maxSteps; n++) {
    const threshold = Math.round(firstThreshold * growth ** (n - 1));
    if (abs >= threshold) steps = n;
    else break;
  }
  return score >= 0 ? steps : -steps;
}

async function getVoteBumpSettings(instanceId) {
  const {
    clampVoteBumpFirstThreshold,
    clampVoteBumpGrowth,
    clampVoteBumpMaxSteps
  } = require('./voteBumpLimits');
  const enabled = (await getConfig(instanceId, 'vote_bump_enabled')) === 'true';
  const firstThreshold = clampVoteBumpFirstThreshold(
    (await getConfig(instanceId, 'vote_bump_first_threshold')) || '3'
  );
  const growth = clampVoteBumpGrowth((await getConfig(instanceId, 'vote_bump_growth')) || '3.33');
  const maxSteps = clampVoteBumpMaxSteps(
    (await getConfig(instanceId, 'vote_bump_max_steps')) || '3'
  );
  return { enabled, firstThreshold, growth, maxSteps };
}

function buildVoteBumpPreview({ firstThreshold, growth, maxSteps }) {
  const { clampVoteBumpMaxSteps } = require('./voteBumpLimits');
  const cappedSteps = clampVoteBumpMaxSteps(maxSteps);
  const rows = [];
  for (let n = 1; n <= cappedSteps; n++) {
    rows.push({
      votes: Math.round(firstThreshold * growth ** (n - 1)),
      places: n
    });
  }
  return rows;
}

async function getNetScoresByQueueItem(instanceId, queueItemIds) {
  if (!queueItemIds.length) return new Map();
  const placeholders = queueItemIds.map((_, i) => `$${i + 2}`).join(',');
  const result = await query(
    `SELECT queue_item_id, COALESCE(SUM(direction), 0)::int AS score
     FROM votes
     WHERE instance_id = $1 AND queue_item_id IN (${placeholders})
     GROUP BY queue_item_id`,
    [instanceId, ...queueItemIds]
  );
  const map = new Map();
  for (const row of result.rows) map.set(row.queue_item_id, row.score);
  return map;
}

async function listUpcomingOrdered(instanceId) {
  const rows = await query(
    `SELECT * FROM queue_items
     WHERE instance_id = $1 AND status IN ('pending', 'handed_off')
     ORDER BY
       CASE status WHEN 'handed_off' THEN 0 ELSE 1 END,
       home_position ASC,
       created_at ASC`,
    [instanceId]
  );
  const pending = rows.rows.filter((r) => r.status === 'pending');
  const handedOff = rows.rows.filter((r) => r.status === 'handed_off');
  const bump = await getVoteBumpSettings(instanceId);
  if (!bump.enabled || pending.length === 0) {
    return [...handedOff, ...pending];
  }
  const scores = await getNetScoresByQueueItem(
    instanceId,
    pending.map((r) => r.id)
  );
  const decorated = pending.map((r) => {
    const score = scores.get(r.id) || 0;
    const steps = voteStepsFromScore(score, bump);
    return {
      ...r,
      vote_score: score,
      vote_steps: steps,
      sort_key: r.home_position - steps
    };
  });
  decorated.sort((a, b) => {
    if (a.sort_key !== b.sort_key) return a.sort_key - b.sort_key;
    if (a.home_position !== b.home_position) return a.home_position - b.home_position;
    return new Date(a.created_at) - new Date(b.created_at);
  });
  // Hard floor: nothing may pass handed_off (already first).
  return [...handedOff, ...decorated];
}

async function insertQueueItem(instanceId, trackInfo, fingerprintId = null) {
  const homePosition = await nextHomePosition(instanceId);
  try {
    const row = await queryOne(
      `INSERT INTO queue_items (
         instance_id, home_position, track_id, track_uri, track_name, artist_name,
         album_art, duration_ms, fingerprint_id, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending')
       RETURNING *`,
      [
        instanceId,
        homePosition,
        trackInfo.id,
        trackInfo.uri,
        trackInfo.name,
        trackInfo.artists,
        trackInfo.album_art || null,
        trackInfo.duration_ms || null,
        fingerprintId
      ]
    );
    return row;
  } catch (err) {
    if (err.code === '23505' && String(err.constraint || '').includes('queue_items_one_active_track')) {
      const duplicate = new Error('duplicate_active_track');
      duplicate.code = 'duplicate_active_track';
      throw duplicate;
    }
    throw err;
  }
}

async function getPlayingItem(instanceId) {
  return queryOne(
    `SELECT * FROM queue_items WHERE instance_id = $1 AND status = 'playing' LIMIT 1`,
    [instanceId]
  );
}

async function getHandedOffItem(instanceId) {
  return queryOne(
    `SELECT * FROM queue_items WHERE instance_id = $1 AND status = 'handed_off' LIMIT 1`,
    [instanceId]
  );
}

async function markPlayed(itemId) {
  await query(
    `UPDATE queue_items SET status = 'played', finished_at = NOW() WHERE id = $1`,
    [itemId]
  );
}

async function markSkipped(itemId) {
  await query(
    `UPDATE queue_items SET status = 'skipped', finished_at = NOW() WHERE id = $1`,
    [itemId]
  );
}

async function markRemoved(itemId) {
  await query(
    `UPDATE queue_items SET status = 'removed', finished_at = NOW() WHERE id = $1`,
    [itemId]
  );
}

async function markPlaying(itemId) {
  await query(
    `UPDATE queue_items
     SET status = 'playing', started_at = COALESCE(started_at, NOW()), handed_off_at = handed_off_at
     WHERE id = $1`,
    [itemId]
  );
}

/**
 * Claim next pending as handed_off (leaves effective "next" for bump/undo).
 * Returns claimed row or null.
 */
async function claimNextForHandoff(instanceId) {
  const existing = await getHandedOffItem(instanceId);
  if (existing) return null;

  const upcoming = await listUpcomingOrdered(instanceId);
  const next = upcoming.find((r) => r.status === 'pending');
  if (!next) return null;

  const claimed = await queryOne(
    `UPDATE queue_items
     SET status = 'handed_off', handed_off_at = NOW()
     WHERE id = $1 AND status = 'pending'
       AND NOT EXISTS (
         SELECT 1 FROM queue_items WHERE instance_id = $2 AND status = 'handed_off'
       )
     RETURNING *`,
    [next.id, instanceId]
  );
  return claimed;
}

async function rollbackHandoff(itemId) {
  await query(
    `UPDATE queue_items SET status = 'pending', handed_off_at = NULL WHERE id = $1 AND status = 'handed_off'`,
    [itemId]
  );
}

async function trackIdsInLocalUpcoming(instanceId) {
  const rows = await query(
    `SELECT track_id FROM queue_items
     WHERE instance_id = $1 AND status IN ('pending', 'handed_off', 'playing')`,
    [instanceId]
  );
  return new Set(rows.rows.map((r) => r.track_id));
}

const queueTailLastFetch = new Map();
const spotifyTailCache = new Map();
const spotifyStateCache = new Map();
const QUEUE_TAIL_MIN_INTERVAL_MS = 15_000;

/**
 * Build guest/admin/bigscreen payload: now playing + uncapped SpotiQueue + Spotify tail.
 * `opts.includeFingerprintIds` should be true only for the queue owner (admin). Guests get
 * `is_mine` instead, so one guest can never learn another guest's device id.
 */
/**
 * Apply per-viewer is_mine and strip fingerprint_id for first-party guests.
 * Cached queue payloads must call this on every response (never serve cached is_mine).
 */
function applyViewerPersonalization(payload, viewerFingerprintId, includeFingerprintIds) {
  if (!payload || !Array.isArray(payload.queue)) return payload;
  const queue = payload.queue.map((row) => {
    if (row?.source !== 'spotiqueue') return row;
    const fp = row.fingerprint_id ?? null;
    const isMine = !!viewerFingerprintId && fp === viewerFingerprintId;
    if (includeFingerprintIds) {
      return { ...row, is_mine: isMine };
    }
    const { fingerprint_id: _fp, guest_label: _label, display_id: _display, ...rest } = row;
    return { ...rest, is_mine: isMine };
  });
  return { ...payload, queue };
}

async function buildCurrentQueuePayload(instance, opts = {}) {
  const { viewerFingerprintId, includeFingerprintIds, forSharedCache = false } = opts;
  const instanceId = instance.id;
  const playing = await getPlayingItem(instanceId);
  const upcoming = await listUpcomingOrdered(instanceId);
  const bump = await getVoteBumpSettings(instanceId);
  const scores = await getNetScoresByQueueItem(
    instanceId,
    upcoming.filter((r) => r.status === 'pending').map((r) => r.id)
  );
  const { loadFingerprintMap, guestFieldsForFingerprint } = require('./guestModeration');
  const fingerprintMap = await loadFingerprintMap(
    instanceId,
    upcoming.map((r) => r.fingerprint_id).concat(playing?.fingerprint_id ? [playing.fingerprint_id] : [])
  );

  let spotifyNow = null;
  let spotifyQueue = [];
  try {
    spotifyNow = await getNowPlaying(instance);
  } catch (err) {
    logger.warn('local_queue_now_playing_failed', {
      instanceId,
      ...logger.errorFields(err)
    });
  }

  const needsSpotifyTail = upcoming.some((r) => r.status === 'handed_off');
  const lastTailFetch = queueTailLastFetch.get(instanceId) || 0;
  const tailDue = Date.now() - lastTailFetch >= QUEUE_TAIL_MIN_INTERVAL_MS;
  if (needsSpotifyTail || tailDue) {
    try {
      const q = await getQueue(instance);
      queueTailLastFetch.set(instanceId, Date.now());
      spotifyQueue = q?.queue || [];
      spotifyTailCache.set(instanceId, spotifyQueue);
      spotifyStateCache.delete(instanceId);
      if (!spotifyNow && q?.currently_playing) {
        spotifyNow = {
          ...q.currently_playing,
          progress_ms: null,
          is_playing: true
        };
      }
    } catch (err) {
      const state = spotifyStateFromError(err);
      if (state) {
        queueTailLastFetch.set(instanceId, Date.now());
        spotifyStateCache.set(instanceId, state);
        if (state === 'unreachable') spotifyQueue = spotifyTailCache.get(instanceId) || [];
        else spotifyTailCache.delete(instanceId);
      } else {
        // The Spotify queue is only extra rows. Keep the last ones until the next refresh.
        queueTailLastFetch.set(instanceId, Date.now());
        spotifyStateCache.delete(instanceId);
        spotifyQueue = spotifyTailCache.get(instanceId) || [];
        logger.warn('local_queue_spotify_queue_failed', {
          instanceId,
          ...logger.errorFields(err)
        });
      }
    }
  } else {
    spotifyQueue = spotifyTailCache.get(instanceId) || [];
  }

  if (
    String(process.env.SPOTIFY_PLAYER_DEBUG || '').toLowerCase() === '1'
    || String(process.env.SPOTIFY_PLAYER_DEBUG || '').toLowerCase() === 'true'
    || process.env.LOG_LEVEL === 'debug'
  ) {
    logger.info('local_queue_spotify_snapshot', {
      instanceId,
      dbPlayingId: playing?.track_id || null,
      dbPlayingName: playing?.track_name || null,
      dbUpcoming: upcoming.length,
      dbHandedOff: upcoming.some((r) => r.status === 'handed_off'),
      spotifyNowId: spotifyNow?.id || null,
      spotifyNowName: spotifyNow?.name || null,
      spotifyNowPlaying: spotifyNow?.is_playing ?? null,
      spotifyQueueLength: spotifyQueue.length
    });
  }

  const currentlyPlaying = playing
    ? {
        id: playing.track_id,
        name: playing.track_name,
        artists: playing.artist_name,
        album_art: playing.album_art,
        duration_ms: playing.duration_ms,
        uri: playing.track_uri,
        queue_item_id: playing.id,
        source: 'spotiqueue',
        progress_ms: spotifyNow?.id === playing.track_id ? spotifyNow.progress_ms : null,
        progress_read_at:
          spotifyNow?.id === playing.track_id ? spotifyNow.progress_read_at : null,
        is_playing: spotifyNow?.id === playing.track_id ? spotifyNow.is_playing : null,
        votable: true
      }
    : spotifyNow
      ? {
          ...spotifyNow,
          source: 'spotify',
          queue_item_id: null,
          votable: false
        }
      : null;

  const ownedIds = new Set(upcoming.map((r) => r.track_id));
  if (playing) ownedIds.add(playing.track_id);
  if (currentlyPlaying?.id) ownedIds.add(currentlyPlaying.id);

  const spotiqueueRows = upcoming.map((r, index) => ({
    id: r.track_id,
    name: r.track_name,
    artists: r.artist_name,
    album_art: r.album_art,
    duration_ms: r.duration_ms,
    uri: r.track_uri,
    queue_item_id: r.id,
    is_mine: forSharedCache
      ? false
      : !!viewerFingerprintId && r.fingerprint_id === viewerFingerprintId,
    ...(forSharedCache || includeFingerprintIds ? { fingerprint_id: r.fingerprint_id } : {}),
    ...guestFieldsForFingerprint(fingerprintMap, r.fingerprint_id),
    status: r.status,
    home_position: r.home_position,
    position: index + 1,
    source: 'spotiqueue',
    starting_soon: r.status === 'handed_off',
    votable: r.status === 'pending',
    vote_score: scores.get(r.id) || 0,
    vote_steps: bump.enabled
      ? voteStepsFromScore(scores.get(r.id) || 0, bump)
      : 0
  }));

  const spotifyTail = [];
  for (const t of spotifyQueue) {
    if (spotifyTail.length >= 10) break;
    if (!t?.id || ownedIds.has(t.id)) continue;
    ownedIds.add(t.id);
    spotifyTail.push({
      ...t,
      source: 'spotify',
      queue_item_id: null,
      votable: false,
      position: spotiqueueRows.length + spotifyTail.length + 1
    });
  }

  const state = spotifyStateCache.get(instanceId);
  return {
    spotify: state
      ? { available: false, state, message: spotifyMessage(state) }
      : { available: true, state: 'ready', message: null },
    currently_playing: currentlyPlaying,
    queue: [...spotiqueueRows, ...spotifyTail],
    spotiqueue_count: spotiqueueRows.length,
    vote_bump: bump.enabled
      ? { ...bump, preview: buildVoteBumpPreview(bump) }
      : { enabled: false }
  };
}

async function tryHandoffNext(instance, instanceId) {
  const claimed = await claimNextForHandoff(instanceId);
  if (!claimed) return null;
  try {
    await addToQueue(instance, claimed.track_uri);
    return claimed;
  } catch (err) {
    await rollbackHandoff(claimed.id);
    logger.warn('playback_handoff_failed', {
      instanceId,
      queueItemId: claimed.id,
      ...logger.errorFields(err)
    });
    return null;
  }
}

/**
 * Drop a phantom Starting soon without calling Spotify's queue API (playback loop is 2s).
 */
async function clearStaleHandoffIfNeeded(instanceId, handedOff, nowPlaying, playing) {
  if (!handedOff) return false;
  if (nowPlaying?.id === handedOff.track_id) return false;

  const handedAt = handedOff.handed_off_at
    ? new Date(handedOff.handed_off_at).getTime()
    : 0;
  if (handedAt && Date.now() - handedAt < HANDOFF_STALE_MS) return false;

  // Still finishing our current track, handoff is supposed to be waiting.
  if (playing && nowPlaying?.id === playing.track_id) return false;

  // Spotify is on a different track; our handoff never became current.
  if (nowPlaying?.id && nowPlaying.id !== handedOff.track_id) {
    await markSkipped(handedOff.id);
    logger.warn('playback_stale_handoff_cleared', {
      instanceId,
      queueItemId: handedOff.id,
      trackId: handedOff.track_id
    });
    return true;
  }

  return false;
}

/** True when Spotify is paused and the track has not naturally finished yet. */
function isMidTrackPaused(nowPlaying) {
  if (!nowPlaying || nowPlaying.is_playing !== false || !nowPlaying.id) return false;
  if (nowPlaying.progress_ms == null || nowPlaying.duration_ms == null) return true;
  const remaining = nowPlaying.duration_ms - nowPlaying.progress_ms;
  // Hold auto-advance for any manual pause until the last ~500ms (natural end).
  return remaining > 500;
}

function remainingMs(nowPlaying) {
  if (nowPlaying?.duration_ms == null || nowPlaying?.progress_ms == null) return null;
  return nowPlaying.duration_ms - nowPlaying.progress_ms;
}

/** True when the playback tick should send the next pending track to Spotify's queue. */
function shouldTriggerNearEndHandoff({ rem, handedOff, nextPending, onPlaying, playing }) {
  if (rem == null || rem > HANDOFF_LEAD_MS || handedOff || !nextPending) return false;
  return onPlaying || !playing;
}

/** Admin skip: queue on Spotify first, then skip (preserves radio/context). */
async function skipToNextPending(instance, instanceId) {
  const playing = await getPlayingItem(instanceId);
  const handed = await getHandedOffItem(instanceId);
  const skipMeta = {
    mode: 'unknown',
    skippedTrackId: playing?.track_id || null,
    skippedQueueItemId: playing?.id || null
  };
  if (playing) await markSkipped(playing.id);

  // Already handed off to Spotify, one skip reaches it.
  if (handed) {
    try {
      await skipToNext(instance);
    } catch (err) {
      if (!isNoActiveDeviceError(err)) {
        logger.warn('admin_skip_spotify_failed', { instanceId, ...logger.errorFields(err) });
      }
      throw err;
    }
    return { ...skipMeta, mode: 'handed' };
  }

  const claimed = await claimNextForHandoff(instanceId);
  if (!claimed) {
    try {
      await skipToNext(instance);
    } catch (err) {
      if (!isNoActiveDeviceError(err)) {
        logger.warn('admin_skip_spotify_failed', { instanceId, ...logger.errorFields(err) });
      }
      throw err;
    }
    return { ...skipMeta, mode: 'spotify_only' };
  }

  try {
    await addToQueue(instance, claimed.track_uri);
  } catch (err) {
    await rollbackHandoff(claimed.id);
    if (!isNoActiveDeviceError(err)) {
      logger.warn('admin_skip_queue_add_failed', {
        instanceId,
        queueItemId: claimed.id,
        ...logger.errorFields(err)
      });
    }
    throw err;
  }

  try {
    await skipToNext(instance);
  } catch (err) {
    // Track is queued; playback loop will promote handed_off when Spotify reaches it.
    if (!isNoActiveDeviceError(err)) {
      logger.warn('admin_skip_spotify_failed', {
        instanceId,
        queueItemId: claimed.id,
        ...logger.errorFields(err)
      });
    }
    throw err;
  }
  return { ...skipMeta, mode: 'claim_handoff', claimedQueueItemId: claimed.id };
}

function queueRowToOptimisticPlaying(row) {
  return {
    id: row.track_id,
    name: row.track_name,
    artists: row.artist_name,
    album_art: row.album_art,
    duration_ms: row.duration_ms,
    uri: row.track_uri,
    queue_item_id: row.id,
    source: 'spotiqueue',
    progress_ms: 0,
    is_playing: true,
    starting_soon: row.status === 'handed_off',
    votable: false,
    _optimistic: true
  };
}

/**
 * Adjust queue payload after admin skip so clients don't wait for Spotify poll lag.
 * @param {object} payload
 * @param {{ handedOffRow?: object|null, skippedTrackId?: string|null }} hints
 */
function applyOptimisticSkipOverlay(payload, { handedOffRow = null, skippedTrackId = null } = {}) {
  if (!payload || typeof payload !== 'object') return payload;
  const queue = Array.isArray(payload.queue) ? [...payload.queue] : [];

  if (handedOffRow) {
    const nextQueue = queue
      .filter((t) => t.queue_item_id !== handedOffRow.id)
      .map((t, index) => ({ ...t, position: index + 1 }));
    return {
      ...payload,
      currently_playing: queueRowToOptimisticPlaying(handedOffRow),
      queue: nextQueue,
      spotiqueue_count: nextQueue.filter((t) => t.source === 'spotiqueue').length,
      optimistic_skip: true
    };
  }

  const staleTrackId = skippedTrackId || payload.currently_playing?.id || null;
  if (staleTrackId && payload.currently_playing?.id === staleTrackId && queue.length > 0) {
    const [next, ...rest] = queue;
    return {
      ...payload,
      currently_playing: {
        ...next,
        progress_ms: 0,
        is_playing: true,
        _optimistic: true
      },
      queue: rest.map((t, index) => ({ ...t, position: index + 1 })),
      spotiqueue_count: rest.filter((t) => t.source === 'spotiqueue').length,
      optimistic_skip: true
    };
  }

  return payload;
}

async function buildAdminQueuePayloadAfterSkip(instance, skipMeta = {}) {
  const payload = await buildCurrentQueuePayload(instance, {
    includeFingerprintIds: true,
    viewerFingerprintId: null
  });
  const handedOff = await getHandedOffItem(instance.id);
  return applyOptimisticSkipOverlay(payload, {
    handedOffRow: handedOff,
    skippedTrackId: skipMeta.skippedTrackId || null
  });
}

async function startNextPending(instance, instanceId) {
  const claimed = await claimNextForHandoff(instanceId);
  if (!claimed) {
    const upcoming = await listUpcomingOrdered(instanceId);
    const next = upcoming.find((r) => r.status === 'pending');
    if (!next) return;
    try {
      await startPlayback(instance, next.track_uri);
      await query(
        `UPDATE queue_items SET status = 'playing', started_at = NOW() WHERE id = $1 AND status = 'pending'`,
        [next.id]
      );
    } catch (err) {
      if (!isNoActiveDeviceError(err)) {
        logger.warn('playback_start_next_failed', { instanceId, ...logger.errorFields(err) });
      }
    }
    return;
  }
  try {
    await startPlayback(instance, claimed.track_uri);
    await markPlaying(claimed.id);
  } catch (err) {
    await rollbackHandoff(claimed.id);
    if (!isNoActiveDeviceError(err)) {
      logger.warn('playback_start_next_failed', { instanceId, ...logger.errorFields(err) });
    }
  }
}

async function processInstancePlayback(instance) {
  const instanceId = instance.id;
  if (!instance.spotify_user_id || !instance.spotify_refresh_token_enc) return;

  let nowPlaying = null;
  try {
    nowPlaying = await getNowPlaying(instance, { strict: true });
  } catch (err) {
    if (err.spotifyUnavailable && err.code !== 'spotify_unreachable') return;
    logger.warn('playback_now_playing_failed', { instanceId, ...logger.errorFields(err) });
    return;
  }

  let playing = await getPlayingItem(instanceId);
  let handedOff = await getHandedOffItem(instanceId);
  let upcoming = await listUpcomingOrdered(instanceId);
  let nextPending = upcoming.find((r) => r.status === 'pending');

  if (handedOff) {
    const cleared = await clearStaleHandoffIfNeeded(
      instanceId,
      handedOff,
      nowPlaying,
      playing
    );
    if (cleared) {
      handedOff = null;
      upcoming = await listUpcomingOrdered(instanceId);
      nextPending = upcoming.find((r) => r.status === 'pending');
    }
  }

  // Promote handed_off → playing when Spotify is on that track.
  if (handedOff && nowPlaying?.id === handedOff.track_id) {
    if (playing && playing.id !== handedOff.id) await markPlayed(playing.id);
    await markPlaying(handedOff.id);
    playing = await getPlayingItem(instanceId);
    handedOff = null;
  }

  // Near-end handoff while our track (or filler) is actively playing.
  if (nowPlaying?.is_playing) {
    const rem = remainingMs(nowPlaying);
    const onPlaying = playing && nowPlaying.id === playing.track_id;
    const onHanded = handedOff && nowPlaying.id === handedOff.track_id;
    if (shouldTriggerNearEndHandoff({ rem, handedOff, nextPending, onPlaying, playing })) {
      await tryHandoffNext(instance, instanceId);
      return;
    }
    if (onPlaying || onHanded) return;
  }

  // Never auto-unpause.
  if (isMidTrackPaused(nowPlaying)) return;

  // Our playing row no longer matches Spotify → close it.
  if (playing && nowPlaying?.id !== playing.track_id) {
    await markPlayed(playing.id);
    playing = null;
  }

  // After our track ended / idle: start next only when not paused.
  if (!playing && !handedOff && nextPending) {
    if (!nowPlaying?.id || (nowPlaying.is_playing === false && !isMidTrackPaused(nowPlaying))) {
      // Finished track with is_playing false near end, or nothing playing.
      if (!nowPlaying?.id || remainingMs(nowPlaying) == null || remainingMs(nowPlaying) <= 1500) {
        await startNextPending(instance, instanceId);
      }
    }
  }
}

/** instanceId -> epoch ms of last HTTP request from a guest/admin client */
const instanceLastSeenAt = new Map();
const INSTANCE_ACTIVE_TTL_MS = 90_000; // poll only if a client was seen in the last 90s

function markInstanceSeen(instanceId) {
  instanceLastSeenAt.set(instanceId, Date.now());
}

function isInstanceActive(instanceId) {
  const last = instanceLastSeenAt.get(instanceId);
  return last != null && Date.now() - last < INSTANCE_ACTIVE_TTL_MS;
}

let playbackRoundRobinIndex = 0;
const MAX_PLAYBACK_INSTANCES_PER_TICK = 1;

async function processAllPlaybackAdvances() {
  const instances = await query(
    `SELECT * FROM instances
     WHERE status = 'active'
       AND spotify_refresh_token_enc IS NOT NULL
       AND spotify_user_id IS NOT NULL`
  );
  const rows = instances.rows;
  if (!rows.length) return;

  // Only process instances that have had a recent client request.
  const active = rows.filter((r) => isInstanceActive(r.id));
  if (!active.length) return;

  // Deduplicate by spotify_user_id: for each unique Spotify account, pick only
  // one representative instance per tick (the one next in round-robin order).
  // Other instances sharing that account will get the same getNowPlaying result
  // from the in-memory cache written by the first call.
  const seenSpotifyUser = new Set();
  const deduped = [];
  // Walk through active list starting at round-robin offset so each instance
  // gets a turn over time.
  const n = active.length;
  for (let i = 0; i < n; i++) {
    const row = active[(playbackRoundRobinIndex + i) % n];
    if (!seenSpotifyUser.has(row.spotify_user_id)) {
      seenSpotifyUser.add(row.spotify_user_id);
      deduped.push(row);
    }
  }

  const batch = deduped.slice(0, MAX_PLAYBACK_INSTANCES_PER_TICK);
  playbackRoundRobinIndex = (playbackRoundRobinIndex + batch.length) % n;

  // After the representative instance fetches now-playing and writes the cache,
  // run the remaining instances that share the same Spotify account so they
  // benefit from the same cached result without extra API calls.
  const sharedInstances = rows.filter(
    (r) => isInstanceActive(r.id) && !batch.some((b) => b.id === r.id)
  );

  for (const instance of [...batch, ...sharedInstances]) {
    try {
      await processInstancePlayback(instance);
      await maybeSampleQueueDepth(instance.id);
    } catch (err) {
      logger.error('playback_advance_error', {
        instanceId: instance.id,
        ...logger.errorFields(err)
      });
    }
  }
}

const DEPTH_SAMPLE_INTERVAL_SEC = 60;
const DEPTH_SAMPLE_RETENTION_SEC = 30 * 86400;
const lastDepthSampleAt = new Map();

async function maybeSampleQueueDepth(instanceId) {
  const now = Math.floor(Date.now() / 1000);
  const last = lastDepthSampleAt.get(instanceId) || 0;
  if (now - last < DEPTH_SAMPLE_INTERVAL_SEC) return;

  lastDepthSampleAt.set(instanceId, now);
  const counts = await queryOne(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
       COUNT(*) FILTER (WHERE status = 'handed_off')::int AS handed_off,
       COUNT(*) FILTER (WHERE status = 'playing')::int AS playing
     FROM queue_items
     WHERE instance_id = $1
       AND status IN ('pending', 'handed_off', 'playing')`,
    [instanceId]
  );
  await query(
    `INSERT INTO queue_depth_samples (instance_id, sampled_at, pending, handed_off, playing)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      instanceId,
      now,
      counts?.pending || 0,
      counts?.handed_off || 0,
      counts?.playing || 0
    ]
  );
  await query(
    `DELETE FROM queue_depth_samples
     WHERE instance_id = $1 AND sampled_at < $2`,
    [instanceId, now - DEPTH_SAMPLE_RETENTION_SEC]
  );
}

function resetSpotifyTailCache(instanceId) {
  queueTailLastFetch.delete(instanceId);
  spotifyTailCache.delete(instanceId);
  spotifyStateCache.delete(instanceId);
}

/** Forget everything cached for a queue's previous Spotify connection. */
function resetSpotifyConnection(instanceId) {
  clearTokenCache(instanceId);
  clearPlayerCaches(instanceId);
  resetSpotifyTailCache(instanceId);
  require('../routes/queue').invalidateQueueCache(instanceId);
}

module.exports = {
  resetSpotifyTailCache,
  resetSpotifyConnection,
  HANDOFF_LEAD_MS,
  HANDOFF_STALE_MS,
  remainingMs,
  shouldTriggerNearEndHandoff,
  COOLDOWN_CHARGE_STATUSES,
  insertQueueItem,
  listUpcomingOrdered,
  buildCurrentQueuePayload,
  applyViewerPersonalization,
  buildAdminQueuePayloadAfterSkip,
  applyOptimisticSkipOverlay,
  queueRowToOptimisticPlaying,
  getPlayingItem,
  getHandedOffItem,
  claimNextForHandoff,
  rollbackHandoff,
  markPlayed,
  markSkipped,
  markRemoved,
  markPlaying,
  processAllPlaybackAdvances,
  processInstancePlayback,
  getVoteBumpSettings,
  buildVoteBumpPreview,
  voteStepsFromScore,
  trackIdsInLocalUpcoming,
  invalidateQueueCache,
  nextHomePosition,
  startNextPending,
  skipToNextPending,
  tryHandoffNext,
  clearStaleHandoffIfNeeded,
  markInstanceSeen
};
