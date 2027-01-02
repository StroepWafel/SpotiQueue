export const TABS = [
  { id: 'spotify', label: 'Spotify' },
  { id: 'queue', label: 'Live queue' },
  { id: 'qr', label: 'QR Code' },
  { id: 'prequeue', label: 'Prequeue' },
  { id: 'devices', label: 'Devices' },
  { id: 'allowlist', label: 'Whitelist' },
  { id: 'songs', label: 'Song rules' },
  { id: 'theme', label: 'Theme' },
  { id: 'config', label: 'Configuration' },
  { id: 'stats', label: 'Statistics' },
  { id: 'danger', label: 'Danger zone' }
]

export const TAB_IDS = TABS.map((tab) => tab.id)
export const DEFAULT_TAB = 'spotify'
const SECTIONED = new Set(['queue', 'allowlist', 'songs', 'theme', 'config', 'stats', 'danger'])

/** Normalize `?p=` and `?s=` for the admin shell. */
export function resolveAdminRoute(p, s) {
  if (!TAB_IDS.includes(p)) return { p: DEFAULT_TAB, s: '' }
  return { p, s: SECTIONED.has(p) ? s || '' : '' }
}

export function isAdminPath(pathname) {
  const parts = String(pathname || '').split('/').filter(Boolean)
  return parts.length >= 2 && parts[1] === 'admin'
}
