const STORAGE_KEY = 'spotiqueue-admin-tour-v1'

const STEPS = [
  { tab: 'live', title: 'Live queue', body: 'Skip tracks, clear the Spotify queue, and ban songs from here.' },
  { tab: 'spotify', title: 'Spotify', body: 'Connect the Spotify account that owns the party speaker.' },
  { tab: 'config', title: 'Configuration', body: 'Toggle voting, guest auth, cooldowns, and song list visibility.' },
  { tab: 'theme', title: 'Theme', body: 'Pick a queue look for guests and the bigscreen.' }
]

export function tourCompleted() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return true
  }
}

export function markTourCompleted() {
  try {
    localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    /* ignore */
  }
}

export function getTourSteps() {
  return STEPS
}