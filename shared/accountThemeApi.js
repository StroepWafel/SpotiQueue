const SESSION_URL = '/api/platform/session'
const THEME_URL = '/api/platform/theme'

export const ACCOUNT_THEME_STORAGE_KEY = 'spotiqueue-theme'
export const ACCOUNT_COMPACT_STORAGE_KEY = 'spotiqueue-compact'

export async function fetchAccountThemeFromSession() {
  try {
    const res = await fetch(SESSION_URL, { credentials: 'include' })
    if (!res.ok) return null
    const data = await res.json()
    if (!data.authenticated || !data.user) return null
    return {
      theme: data.user.theme || 'system',
      compactMode: !!data.user.compactMode
    }
  } catch {
    return null
  }
}

export async function persistAccountTheme({ theme, compactMode }) {
  const body = {}
  if (theme != null) body.theme = theme
  if (compactMode != null) body.compactMode = !!compactMode
  const res = await fetch(THEME_URL, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error || 'Could not save theme')
  }
  return res.json()
}

export function readLocalTheme(storageKey = ACCOUNT_THEME_STORAGE_KEY) {
  if (typeof window === 'undefined') return 'system'
  return localStorage.getItem(storageKey) || 'system'
}

export function readLocalCompact(storageKey = ACCOUNT_COMPACT_STORAGE_KEY) {
  if (typeof window === 'undefined') return false
  return localStorage.getItem(storageKey) === '1'
}

export function writeLocalTheme(theme, storageKey = ACCOUNT_THEME_STORAGE_KEY) {
  if (typeof window === 'undefined') return
  localStorage.setItem(storageKey, theme)
}

export function writeLocalCompact(compact, storageKey = ACCOUNT_COMPACT_STORAGE_KEY) {
  if (typeof window === 'undefined') return
  localStorage.setItem(storageKey, compact ? '1' : '0')
}