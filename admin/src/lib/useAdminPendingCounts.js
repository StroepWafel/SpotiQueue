import { useCallback, useEffect, useState } from 'react'
import axios from '@/lib/api'

const POLL_MS = 15_000

export default function useAdminPendingCounts(active) {
  const [counts, setCounts] = useState({
    guest_song_requests: 0,
    prequeue: 0,
    guest_whitelist_requests: 0
  })

  const refresh = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/admin/pending-counts')
      setCounts({
        guest_song_requests: data.guest_song_requests || 0,
        prequeue: data.prequeue || 0,
        guest_whitelist_requests: data.guest_whitelist_requests || 0
      })
    } catch {
      setCounts({
        guest_song_requests: 0,
        prequeue: 0,
        guest_whitelist_requests: 0
      })
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    const load = async () => {
      try {
        const { data } = await axios.get('/api/admin/pending-counts')
        if (cancelled) return
        setCounts({
          guest_song_requests: data.guest_song_requests || 0,
          prequeue: data.prequeue || 0,
          guest_whitelist_requests: data.guest_whitelist_requests || 0
        })
      } catch {
        if (!cancelled) {
          setCounts({
            guest_song_requests: 0,
            prequeue: 0,
            guest_whitelist_requests: 0
          })
        }
      }
    }
    load()
    const id = setInterval(load, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [active])

  return { counts, refresh }
}
