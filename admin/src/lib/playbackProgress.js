export const PLAYBACK_SEEK_BACKWARD_MS = 5000
export const PLAYBACK_EXTRAPOLATION_SLACK_MS = 500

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

export function getExtrapolatedProgressMs(track, playbackAnchor = null) {
  if (!track?.duration_ms) return 0
  if (!track.is_playing) return track.progress_ms ?? 0
  if (!playbackAnchor) return track.progress_ms ?? 0
  return Math.min(
    playbackAnchor.baseProgressMs + (Date.now() - playbackAnchor.clientReceivedAt),
    track.duration_ms
  )
}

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
