/**
 * Guest/admin poll cadence. Spotify app budget is ~20 calls / 30s per client id;
 * target ~75% (15/30s) headroom across now-playing, queue rebuild, and playback worker.
 */
export const POLL_QUEUE_MS = 3000
export const POLL_VOTES_MS = 3000
export const POLL_NOW_PLAYING_MS = 7000
/** Faster now-playing polls while waiting for server to confirm a predicted track change. */
export const POLL_NOW_PLAYING_LATCH_MS = 3000
/** Guest shell shared public config (server Cache-Control max-age=2). */
export const POLL_PUBLIC_CONFIG_MS = 5000
