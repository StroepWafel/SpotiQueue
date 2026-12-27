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
} from '../../../shared/accountThemeApi.js'
import { applyAccountThemeToDocument } from '../../../shared/applyAccountTheme.js'

const ThemeContext = createContext({
  theme: 'system',
  compactMode: false,
  setTheme: () => null,
  setCompactMode: () => null
})

export function ThemeProvider({ children, defaultTheme = 'system', storageKey = ACCOUNT_THEME_STORAGE_KEY }) {
  const [theme, setThemeState] = useState(() => readLocalTheme(storageKey))
  const [compactMode, setCompactModeState] = useState(() => readLocalCompact())
  const accountSyncRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const remote = await fetchAccountThemeFromSession()
      if (cancelled) return
      if (remote) {
        accountSyncRef.current = true
        setThemeState(remote.theme)
        setCompactModeState(remote.compactMode)
        writeLocalTheme(remote.theme, storageKey)
        writeLocalCompact(remote.compactMode)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [storageKey])

  useEffect(() => {
    applyAccountThemeToDocument(theme, compactMode)
  }, [theme, compactMode])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (theme === 'system') applyAccountThemeToDocument('system', compactMode)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme, compactMode])

  const persistRemote = useCallback(
    async (nextTheme, nextCompact) => {
      if (!accountSyncRef.current) return
      try {
        await persistAccountTheme({
          theme: nextTheme,
          compactMode: nextCompact
        })
      } catch {
        /* keep local preference if offline */
      }
    },
    []
  )

  const setTheme = useCallback(
    (newTheme) => {
      writeLocalTheme(newTheme, storageKey)
      setThemeState(newTheme)
      void persistRemote(newTheme, compactMode)
    },
    [compactMode, persistRemote, storageKey]
  )

  const setCompactMode = useCallback(
    (next) => {
      writeLocalCompact(next)
      setCompactModeState(next)
      void persistRemote(theme, next)
    },
    [persistRemote, theme]
  )

  return (
    <ThemeContext.Provider value={{ theme, compactMode, setTheme, setCompactMode }}>
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within a ThemeProvider')
  return context
}