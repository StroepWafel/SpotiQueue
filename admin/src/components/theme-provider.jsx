import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  fetchAccountThemeFromSession,
  persistAccountTheme,
  readLocalCompact,
  readLocalTheme,
  writeLocalCompact,
  writeLocalTheme,
  ACCOUNT_COMPACT_STORAGE_KEY,
  ACCOUNT_THEME_STORAGE_KEY
} from '@shared/accountThemeApi.js'
import { applyAccountThemeToDocument, resolveEffectiveTheme } from '@shared/applyAccountTheme.js'

const VALID = new Set(['light', 'dark', 'system'])
const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

const ThemeContext = createContext({
  theme: 'system',
  resolvedTheme: 'light',
  compactMode: false,
  setTheme: () => null,
  setCompactMode: () => null
})

function storedTheme() {
  try {
    const value = readLocalTheme()
    return VALID.has(value) ? value : 'system'
  } catch {
    return 'system'
  }
}

function storedCompact() {
  try {
    return readLocalCompact()
  } catch {
    return false
  }
}

function apply(theme, compact) {
  const root = document.documentElement
  root.classList.add('theme-switching')
  applyAccountThemeToDocument(theme, compact, { transition: false })
  void root.offsetHeight
  requestAnimationFrame(() => root.classList.remove('theme-switching'))
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(storedTheme)
  const [compactMode, setCompactModeState] = useState(storedCompact)
  const [resolvedTheme, setResolvedTheme] = useState(() => resolveEffectiveTheme(theme))
  const accountSyncRef = useRef(false)
  const touchedRef = useRef(false)

  useEffect(() => {
    if (isDemoMode) return undefined
    let cancelled = false
    fetchAccountThemeFromSession().then((remote) => {
      if (cancelled || !remote) return
      accountSyncRef.current = true
      if (touchedRef.current) {
        persistAccountTheme({ theme: storedTheme(), compactMode: storedCompact() }).catch(() => {})
        return
      }
      const nextTheme = VALID.has(remote.theme) ? remote.theme : 'system'
      setThemeState(nextTheme)
      setCompactModeState(remote.compactMode)
      writeLocalTheme(nextTheme)
      writeLocalCompact(remote.compactMode)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const update = () => {
      apply(theme, compactMode)
      setResolvedTheme(resolveEffectiveTheme(theme))
    }
    update()
    if (theme !== 'system') return undefined
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [theme, compactMode])

  // Follow changes made in another tab, such as the account app.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === ACCOUNT_THEME_STORAGE_KEY) setThemeState(storedTheme())
      if (e.key === ACCOUNT_COMPACT_STORAGE_KEY) setCompactModeState(storedCompact())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const persistRemote = useCallback((changes) => {
    touchedRef.current = true
    if (!accountSyncRef.current) return
    persistAccountTheme(changes).catch(() => {
      /* keep the local preference if offline */
    })
  }, [])

  const setTheme = useCallback(
    (next) => {
      if (!VALID.has(next)) return
      writeLocalTheme(next)
      setThemeState(next)
      persistRemote({ theme: next })
    },
    [persistRemote]
  )

  const setCompactMode = useCallback(
    (next) => {
      const value = !!next
      writeLocalCompact(value)
      setCompactModeState(value)
      persistRemote({ compactMode: value })
    },
    [persistRemote]
  )

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, compactMode, setTheme, setCompactMode }}>
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
