import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import axios from '@/lib/api'
import { POLL_PUBLIC_CONFIG_MS } from '@/lib/pollIntervals'
import { queueAccessStampFromConfig } from '@/lib/publicConfigStamp'

const GuestPublicConfigContext = createContext(null)

export function GuestPublicConfigProvider({ children, instanceSlug }) {
  const [publicConfig, setPublicConfig] = useState(null)

  const refreshPublicConfig = useCallback(async () => {
    try {
      const res = await axios.get('/api/config/public')
      const data = res.data && typeof res.data === 'object' ? res.data : null
      if (data) setPublicConfig(data)
      return data
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    setPublicConfig(null)
    refreshPublicConfig()
    const id = setInterval(refreshPublicConfig, POLL_PUBLIC_CONFIG_MS)
    return () => clearInterval(id)
  }, [instanceSlug, refreshPublicConfig])

  const accessStamp = useMemo(() => queueAccessStampFromConfig(publicConfig), [publicConfig])

  const value = useMemo(
    () => ({ publicConfig, accessStamp, refreshPublicConfig }),
    [publicConfig, accessStamp, refreshPublicConfig]
  )

  return (
    <GuestPublicConfigContext.Provider value={value}>
      {children}
    </GuestPublicConfigContext.Provider>
  )
}

export function useGuestPublicConfig() {
  const ctx = useContext(GuestPublicConfigContext)
  if (!ctx) throw new Error('useGuestPublicConfig must be used within GuestPublicConfigProvider')
  return ctx
}