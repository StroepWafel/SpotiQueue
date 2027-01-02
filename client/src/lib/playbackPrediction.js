/** Backward report smaller than this vs last poll is treated as a stale Spotify read. */
export const PLAYBACK_SEEK_BACKWARD_MS = 5000
/** Jitter slack when comparing poll snapshots to local extrapolation. */
export const PLAYBACK_EXTRAPOLATION_SLACK_MS = 500

/** Progress at client receive from server read time + server elapsed + one-way client delay. */
export function buildPlaybackAnchorFromServer(track, serverTime, clientReceivedAt = Date.now()) {
  const base = track?.progress_ms ?? 0
  if (!track?.is_playing || !track?.duration_ms) {
    return { clientReceivedAt, baseProgressMs: base }
  }
  const readAt = track.progress_read_at
  if (readAt == null || serverTime == null) {
    return { clientReceivedAt, baseProgressMs: base }
  }
  const serverElapsed = Math.max(0, serverTime - readAt)
  const clientOneWayMs = Math.max(0, clientReceivedAt - serverTime)
  return {
    clientReceivedAt,
    baseProgressMs: Math.min(base + serverElapsed + clientOneWayMs, track.duration_ms)
  }
}

/** Extrapolate playback position from a client-local anchor. */
export function getExtrapolatedProgressMs(track, playbackAnchor = null) {
  if (!track?.duration_ms) return 0
  if (!track.is_playing) return track.progress_ms ?? 0
  if (!playbackAnchor) return track.progress_ms ?? 0
  return Math.min(
    playbackAnchor.baseProgressMs + (Date.now() - playbackAnchor.clientReceivedAt),
    track.duration_ms
  )
}

export function getRemainingMs(track, clientReceivedAt, playbackAnchor = null) {
  if (!track?.duration_ms) return null
  const currentMs = getExtrapolatedProgressMs(track, playbackAnchor)
  return Math.max(0, track.duration_ms - currentMs)
}

/**
 * Merge a poll into the playback anchor without jumping backward on stale Spotify reads.
 * Returns { anchor, updated } where updated means callers should refresh client receive time.
 */
export function applyPlaybackPoll(
  prevTrack,
  incomingTrack,
  prevAnchor,
  serverTime,
  clientReceivedAt = Date.now()
) {
  if (!incomingTrack) {
    return { anchor: null, updated: false }
  }

  const incoming = buildPlaybackAnchorFromServer(incomingTrack, serverTime, clientReceivedAt)
  const trackChanged = !prevTrack || prevTrack.id !== incomingTrack.id
  const playStateChanged = !!prevTrack && prevTrack.is_playing !== incomingTrack.is_playing

  if (trackChanged || playStateChanged || !incomingTrack.is_playing) {
    return { anchor: incoming, updated: true }
  }

  if (!prevAnchor) {
    return { anchor: incoming, updated: true }
  }

  const extrapolated = Math.min(
    prevAnchor.baseProgressMs + (clientReceivedAt - prevAnchor.clientReceivedAt),
    incomingTrack.duration_ms
  )
  const backwardMs = extrapolated - incoming.baseProgressMs

  if (backwardMs > PLAYBACK_EXTRAPOLATION_SLACK_MS) {
    if (backwardMs < PLAYBACK_SEEK_BACKWARD_MS) {
      return { anchor: prevAnchor, updated: false }
    }
    return { anchor: incoming, updated: true }
  }

  return { anchor: incoming, updated: true }
}

export function isHandedOffQueueTrack(track) {
  return track?.starting_soon === true || track?.status === 'handed_off'
}

/**
 * Switch UI when the local timer reaches (or passes) track length.
 * Tiny slack covers timer tick granularity so we don't wait an extra poll frame.
 */
export function shouldPredictTrackEnd(track, fetchedAt, thresholdMs = 50) {
  if (!track?.duration_ms) return false
  const remaining = getRemainingMs(track, fetchedAt)
  if (remaining == null) return false

  // Local clock at/past end (or within tick slack).
  if (remaining <= thresholdMs) return true

  // Stale pause at/near end: Spotify may already have advanced.
  if (!track.is_playing && remaining <= 250) return true

  return false
}

/** First upcoming track after the current one (prefers server handoff row). */
export function getNextQueueTrack(queue, currentTrackId) {
  if (!Array.isArray(queue) || !queue.length) return null

  const handedOff = queue.find(
    (t) => t?.id && t.id !== currentTrackId && isHandedOffQueueTrack(t)
  )
  if (handedOff) return handedOff

  const filtered = currentTrackId
    ? queue.filter((t) => t?.id && t.id !== currentTrackId)
    : queue
  return filtered[0] || null
}

/**
 * Merge server now-playing with optimistic next-track prediction.
 * Returns { track, isPredicted, predictedFromId }.
 */
export function resolvePredictedNowPlaying(nowPlaying, fetchedAt, queue) {
  if (!nowPlaying) {
    return { track: null, isPredicted: false, predictedFromId: null }
  }

  const next = getNextQueueTrack(queue, nowPlaying.id)
  if (!next) {
    return { track: nowPlaying, isPredicted: false, predictedFromId: null }
  }

  if (!shouldPredictTrackEnd(nowPlaying, fetchedAt)) {
    return { track: nowPlaying, isPredicted: false, predictedFromId: null }
  }

  return {
    track: {
      ...next,
      progress_ms: 0,
      duration_ms: next.duration_ms ?? nowPlaying.duration_ms,
      is_playing: true,
      _predicted: true
    },
    isPredicted: true,
    predictedFromId: nowPlaying.id
  }
}

/** Queue list with the predicted now-playing track removed from up next. */
export function filterQueueForDisplay(queue, displayTrack, predictedFromId) {
  if (!Array.isArray(queue)) return []
  const hideIds = new Set(
    [displayTrack?.id, predictedFromId].filter(Boolean)
  )
  return queue.filter((t) => t?.id && !hideIds.has(t.id))
}

/** Warm the browser cache for the next cover art. */
export function preloadAlbumArt(url) {
  if (!url || typeof Image === 'undefined') return
  const img = new Image()
  img.src = url
}

/** Max time to hold a predicted track before accepting server truth. */
export const PREDICTION_LATCH_TIMEOUT_MS = 15000

/**
 * @typedef {{ latchedFromId: string, latchedToId: string, latchedAt: number }} PredictionLatch
 */

export function isPredictionLatchExpired(latch, now = Date.now()) {
  if (!latch?.latchedAt) return true
  return now - latch.latchedAt > PREDICTION_LATCH_TIMEOUT_MS
}

/** Whether an incoming now-playing poll should update client state during a latch. */
export function shouldAcceptNowPlayingPoll(incomingTrack, latch) {
  if (!latch?.latchedToId || isPredictionLatchExpired(latch)) {
    return { accept: true, clearLatch: false }
  }
  const incomingId = incomingTrack?.id ?? null
  if (incomingId === latch.latchedToId) {
    return { accept: true, clearLatch: true }
  }
  if (incomingId === latch.latchedFromId) {
    return { accept: false, clearLatch: false }
  }
  if (incomingId) {
    return { accept: true, clearLatch: true }
  }
  return { accept: true, clearLatch: false }
}

/** Bump client fetchedAt when the server anchor changed; keep it when the snapshot is unchanged (stale cache). */
export function shouldUpdateNowPlayingFetchedAt(prevTrack, incomingTrack) {
  if (!incomingTrack) return false
  if (!prevTrack || prevTrack.id !== incomingTrack.id) return true
  if (prevTrack.is_playing !== incomingTrack.is_playing) return true
  if ((prevTrack.progress_read_at ?? null) !== (incomingTrack.progress_read_at ?? null)) {
    return true
  }
  return (prevTrack.progress_ms ?? 0) !== (incomingTrack.progress_ms ?? 0)
}

/** Build display track from a latched prediction when server still reports the old song. */
export function resolveLatchedDisplayTrack(nowPlaying, queue, latch) {
  if (!latch?.latchedToId || !latch.latchedFromId || isPredictionLatchExpired(latch)) {
    return null
  }
  if (nowPlaying?.id !== latch.latchedFromId) return null
  const next =
    queue.find((t) => t?.id === latch.latchedToId) ||
    getNextQueueTrack(queue, latch.latchedFromId)
  if (!next?.id || next.id !== latch.latchedToId) return null
  return {
    track: {
      ...next,
      progress_ms: 0,
      duration_ms: next.duration_ms ?? nowPlaying.duration_ms,
      is_playing: true,
      _predicted: true
    },
    isPredicted: true,
    predictedFromId: latch.latchedFromId
  }
}
