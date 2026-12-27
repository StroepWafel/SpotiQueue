import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import api, { apiError } from './api'
import { useSession } from './session'

const UpdatesContext = createContext({ status: null, error: '', loading: false, load: async () => {} })

export function UpdatesProvider({ children }) {
  const { user } = useSession()
  const userId = user?.id
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/api/platform/releases/status')
      setStatus(data)
      return data
    } catch (err) {
      setError(apiError(err, 'Could not check for updates.'))
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!userId) {
      setStatus(null)
      return
    }
    load()
  }, [userId, load])

  return <UpdatesContext.Provider value={{ status, error, loading, load }}>{children}</UpdatesContext.Provider>
}

export const useUpdates = () => useContext(UpdatesContext)
