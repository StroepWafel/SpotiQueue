import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import api, { apiError } from '@/lib/api'
import { useSession } from '@/lib/session'
import {
  ACCOUNT_COMPACT_STORAGE_KEY,
  ACCOUNT_THEME_STORAGE_KEY,
  readLocalCompact,
  readLocalTheme,
  writeLocalCompact,
  writeLocalTheme
} from '@shared/accountThemeApi.js'
import { applyAccountThemeToDocument } from '@shared/applyAccountTheme.js'

const VALID = new Set(['light', 'dark', 'system'])

const ThemeContext = createContext({
  theme: 'system',
  compactMode: false,
  setTheme: () => {},
  setCompactMode: () => {}
})

function apply(theme, compact) {
  const root = document.documentElement
  root.classList.add('theme-switching')
  applyAccountThemeToDocument(theme, compact, { transition: false })
  void root.offsetHeight
  requestAnimationFrame(() => root.classList.remove('theme-switching'))
}

export function ThemeProvider({ children }) {
  const { user } = useSession()
  const [theme, setThemeState] = useState(() => (VALID.has(readLocalTheme()) ? readLocalTheme() : 'system'))
  const [compactMode, setCompactState] = useState(() => readLocalCompact())
  const syncedUser = useRef(null)

  useEffect(() => {
    if (!user) {
      syncedUser.current = null
      return
    }
    if (syncedUser.current === user.id) return
    syncedUser.current = user.id
    const nextTheme = VALID.has(user.theme) ? user.theme : 'system'
    setThemeState(nextTheme)
    setCompactState(!!user.compactMode)
    writeLocalTheme(nextTheme)
    writeLocalCompact(!!user.compactMode)
  }, [user])

  // Follow changes made in another tab, such as a queue or its admin.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === ACCOUNT_THEME_STORAGE_KEY && VALID.has(e.newValue)) setThemeState(e.newValue)
      if (e.key === ACCOUNT_COMPACT_STORAGE_KEY) setCompactState(e.newValue === '1')
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    apply(theme, compactMode)
    if (theme !== 'system') return undefined
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => apply('system', compactMode)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme, compactMode])

  const setTheme = useCallback(
    async (next) => {
      if (!VALID.has(next)) return null
      const previous = theme
      setThemeState(next)
      writeLocalTheme(next)
      if (!user) return null
      try {
        await api.put('/api/platform/theme', { theme: next })
        return null
      } catch (err) {
        setThemeState(previous)
        writeLocalTheme(previous)
        return apiError(err, 'Could not save theme.')
      }
    },
    [theme, user]
  )

  const setCompactMode = useCallback(
    async (next) => {
      const value = !!next
      setCompactState(value)
      writeLocalCompact(value)
      if (!user) return null
      try {
        await api.put('/api/platform/theme', { compactMode: value })
        return null
      } catch (err) {
        setCompactState(!value)
        writeLocalCompact(!value)
        return apiError(err, 'Could not save compact mode.')
      }
    },
    [user]
  )

  return (
    <ThemeContext.Provider value={{ theme, compactMode, setTheme, setCompactMode }}>
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
