import { useSyncExternalStore } from 'react'

/** Shared Spotify state for the guest page, fed by the queue poll. */
let current = null
const listeners = new Set()

export function setSpotifyAvailability(spotify) {
  const next = spotify && spotify.available === false ? spotify : null
  if (current?.state === next?.state && current?.message === next?.message) return
  current = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Returns the unavailable state, or null while Spotify is usable. */
export function useSpotifyUnavailable() {
  return useSyncExternalStore(subscribe, () => current)
}
