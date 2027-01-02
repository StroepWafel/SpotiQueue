/** Stable stamp for queue localStorage cache when access-related config changes. */
export function queueAccessStampFromConfig(config) {
  if (!config || typeof config !== 'object') return ''
  return JSON.stringify({
    queueing_enabled: config.queueing_enabled,
    guest_whitelist_enabled: config.guest_whitelist_enabled,
    song_whitelist_enabled: config.song_whitelist_enabled,
    prequeue_enabled: config.prequeue_enabled
  })
}