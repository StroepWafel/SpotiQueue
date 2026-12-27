import { getRemainingMs } from './playbackPrediction'

function remainingMs(nowPlaying, playbackAnchor) {
  if (!nowPlaying?.duration_ms) return 0
  const ms = getRemainingMs(nowPlaying, undefined, playbackAnchor)
  if (!Number.isFinite(ms) || ms < 0) return 0
  return ms
}

/** Time before the first SpotiQueue pending row can start (now playing tail or Spotify filler). */
function spotiqueueLeadInMs(nowPlaying, playbackAnchor, hasPendingSpotiqueue) {
  if (!nowPlaying || !hasPendingSpotiqueue) {
    return nowPlaying?.source === 'spotiqueue' ? remainingMs(nowPlaying, playbackAnchor) : 0
  }
  if (nowPlaying.source === 'spotiqueue' || nowPlaying.source === 'spotify') {
    return remainingMs(nowPlaying, playbackAnchor)
  }
  return 0
}

/**
 * @param {number} ms
 * @param {{ leadingMinus?: boolean }} [opts] Per-song "time until" uses leadingMinus for a countdown look.
 */
export function formatCountdownMs(ms, opts = {}) {
  const { leadingMinus = false } = opts
  if (!Number.isFinite(ms) || ms <= 0) return '0m 0s'
  const totalSec = Math.ceil(ms / 1000)
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  const body = `${minutes}m ${seconds}s`
  return leadingMinus ? `-${body}` : body
}

/**
 * Cumulative "starts in" offsets for SpotiQueue pending rows in display order.
 * @param {object[]} orderedTracks rows with duration_ms and source
 * @param {object|null} nowPlaying
 * @param {object|null} playbackAnchor
 * @returns {Map<string, number>} queue_item_id -> ms until start
 */
export function buildTimeUntilByQueueItem(orderedTracks, nowPlaying, playbackAnchor) {
  const map = new Map()
  const pendingSpotiqueue = (orderedTracks || []).filter(
    (t) => t?.source === 'spotiqueue' && t.queue_item_id
  )
  if (pendingSpotiqueue.length === 0) return map

  let offsetMs = spotiqueueLeadInMs(nowPlaying, playbackAnchor, true)

  for (const track of pendingSpotiqueue) {
    map.set(String(track.queue_item_id), offsetMs)
    const dur = track.duration_ms
    if (Number.isFinite(dur) && dur > 0) offsetMs += dur
  }
  return map
}

/** Total wait for SpotiQueue songs only (ignores Spotify-native queue with no SpotiQueue rows). */
export function computeTotalQueueWaitMs(orderedTracks, nowPlaying, playbackAnchor) {
  const pendingSpotiqueue = (orderedTracks || []).filter((t) => t?.source === 'spotiqueue')
  const nowIsSpotiqueue = nowPlaying?.source === 'spotiqueue'
  if (pendingSpotiqueue.length === 0 && !nowIsSpotiqueue) return 0

  let total = spotiqueueLeadInMs(
    nowPlaying,
    playbackAnchor,
    pendingSpotiqueue.length > 0
  )
  for (const track of pendingSpotiqueue) {
    const dur = track.duration_ms
    if (Number.isFinite(dur) && dur > 0) total += dur
  }
  return total
}
