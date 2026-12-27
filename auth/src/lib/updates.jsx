import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import api, { apiError } from './api'
import { useSession } from './session'
import { ReleaseNotesModal } from '@/components/ReleaseNotes'

const UpdatesContext = createContext({ status: null, error: '', loading: false, load: async () => {}, acknowledge: async () => {} })
const MODAL_ROUTES = new Set(['/dashboard', '/create', '/settings'])
const POLL_MS = 30 * 60 * 1000

export function UpdatesProvider({ children }) {
  const { user, readOnly } = useSession()
  const userId = user?.id
  const { pathname, key: locationKey } = useLocation()
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [modalReleases, setModalReleases] = useState([])
  const autoOpened = useRef(null)

  const load = useCallback(async ({ refresh = false, quiet = false } = {}) => {
    if (!quiet) {
      setLoading(true)
      setError('')
    }
    try {
      const { data } = await api.get('/api/platform/releases/status', { params: refresh ? { refresh: 1 } : undefined })
      setStatus(data)
      setError('')
      return data
    } catch (err) {
      if (!quiet) setError(apiError(err, 'Could not check for updates.'))
      return null
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  const acknowledge = useCallback(async (tag) => {
    await api.post('/api/platform/releases/acknowledge', { tag })
    setStatus((s) => (s ? { ...s, acknowledgedTag: tag, hasUnacknowledged: false, releasesSinceAcknowledged: [] } : s))
  }, [])

  const loadedFor = useRef(null)
  useEffect(() => {
    if (!userId) {
      loadedFor.current = null
      autoOpened.current = null
      setStatus(null)
      setModalReleases([])
      return
    }
    const quiet = loadedFor.current === userId
    loadedFor.current = userId
    load({ quiet })
  }, [userId, pathname, load])

  useEffect(() => {
    if (!userId) return undefined
    const timer = setInterval(() => load({ quiet: true }), POLL_MS)
    return () => clearInterval(timer)
  }, [userId, load])

  // Following a link inside the notes closes them.
  useEffect(() => { setModalReleases([]) }, [locationKey])

  useEffect(() => {
    const unread = status?.releasesSinceAcknowledged || []
    if (!unread.length || modalReleases.length) return
    if (!MODAL_ROUTES.has(pathname.replace(/\/$/, ''))) return
    const latest = unread[0].tag
    if (autoOpened.current === latest) return
    autoOpened.current = latest
    setModalReleases(unread)
    if (!readOnly) acknowledge(latest).catch(() => {})
  }, [status, pathname, modalReleases.length, readOnly, acknowledge])

  return (
    <UpdatesContext.Provider value={{ status, error, loading, load, acknowledge }}>
      {children}
      <ReleaseNotesModal releases={modalReleases} onClose={() => setModalReleases([])} />
    </UpdatesContext.Provider>
  )
}

export const useUpdates = () => useContext(UpdatesContext)
