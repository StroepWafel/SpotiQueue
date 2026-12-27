import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import api, { SESSION_EXPIRED_EVENT } from './api'

const SessionContext = createContext(null)

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null)
  const [config, setConfig] = useState({ oauth: {}, rememberDays: 30, resetDelivery: 'log' })
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/api/platform/session')
      setSession(data)
      setLoadError('')
      return data
    } catch (err) {
      setLoadError('Could not reach the SpotiQueue server.')
      throw err
    }
  }, [])

  const refreshConfig = useCallback(async () => {
    try {
      const { data } = await api.get('/api/platform/public-config')
      setConfig((prev) => ({ ...prev, ...data }))
    } catch {
      /* keep defaults */
    }
  }, [])

  useEffect(() => {
    refresh().catch(() => {})
    refreshConfig()
    const onExpired = () => refresh().catch(() => {})
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [refresh, refreshConfig])

  const signOut = useCallback(async () => {
    try {
      await api.post('/api/platform/logout')
    } finally {
      setSession({ authenticated: false, bootstrapAllowed: false })
      refresh().catch(() => {})
    }
  }, [refresh])

  const setInstances = useCallback((update) => {
    setSession((prev) => (prev ? { ...prev, instances: update(prev.instances || []) } : prev))
  }, [])

  const value = useMemo(
    () => ({
      session,
      config,
      loadError,
      refresh,
      refreshConfig,
      signOut,
      setInstances,
      user: session?.user || null,
      instances: session?.instances || [],
      readOnly: !!session?.banned
    }),
    [session, config, loadError, refresh, refreshConfig, signOut, setInstances]
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  return useContext(SessionContext)
}

/** Only allow instance admin pages on this origin as an external post-login destination. */
export function safeAdminReturn(value) {
  if (!value || typeof value !== 'string') return null
  return /^\/[a-z0-9][a-z0-9-]{1,30}[a-z0-9]\/admin(\/[a-z0-9-]*)*\/?(\?[a-zA-Z0-9_=&-]*)?$/.test(value) ? value : null
}

/** Only allow in-app account routes as a post-login destination. */
export function safeNext(next) {
  if (!next || typeof next !== 'string') return '/dashboard'
  if (!/^\/(dashboard|create|settings|updates)(\?|$)/.test(next)) return '/dashboard'
  return next
}
