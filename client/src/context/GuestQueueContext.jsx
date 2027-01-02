import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import axios from '@/lib/api'
import { usePredictedPlayback } from '@/hooks/usePredictedPlayback'
import {
  POLL_NOW_PLAYING_LATCH_MS,
  POLL_NOW_PLAYING_MS,
  POLL_QUEUE_MS,
  POLL_VOTES_MS
} from '@/lib/pollIntervals'
import { useGuestPublicConfig } from '@/context/GuestPublicConfigContext'
import { queueAccessStampFromConfig } from '@/lib/publicConfigStamp'
import {
  shouldAcceptNowPlayingPoll,
  applyPlaybackPoll
} from '@/lib/playbackPrediction'
import {
  applyOptimisticVotes,
  buildOptimisticQueueItem,
  computeVoteToggle,
  filterUpNext,
  mergeQueueWithOptimistic,
  nextOptimisticClientId,
  parseTrackIdFromUrl
} from '@/lib/optimisticQueue'

const GuestQueueContext = createContext(null)

const CACHE_TTL = 30000

function cacheKey(slug) {
  return `spotiqueue.queue.current.v1.${slug || 'unknown'}`
}

function readCache(slug) {
  try {
    const raw = localStorage.getItem(cacheKey(slug))
    if (!raw) return null
    const { data, expires, accessStamp } = JSON.parse(raw)
    if (Date.now() < expires) return { data, accessStamp: accessStamp || '' }
  } catch { /* ignore */ }
  return null
}

function isQueueRefreshAuthError(err) {
  const status = err?.response?.status
  if (status === 401) return true
  if (status === 403) {
    const code = err?.response?.data?.code
    return code === 'not_whitelisted' || code === 'guest_not_allowlisted' || code === 'auth_required'
  }
  return false
}

function undoErrorMessage(err) {
  const status = err?.response?.status
  const serverError = typeof err?.response?.data?.error === 'string' ? err.response.data.error : ''
  if (serverError) return serverError
  if (status === 503) return 'Undo is currently disabled.'
  if (status === 404) return 'No songs available to undo.'
  if (status === 403) return 'That song cannot be undone right now.'
  if (status === 409) return 'That song can no longer be undone.'
  return 'Could not undo that song.'
}

function stripOwnershipFromQueuePayload(data) {
  if (!data || !Array.isArray(data.queue)) return data
  return {
    ...data,
    queue: data.queue.map((row) => {
      if (!row || typeof row !== 'object') return row
      const { is_mine: _mine, fingerprint_id: _fp, ...rest } = row
      return rest
    })
  }
}

function writeCache(slug, data, accessStamp = '') {
  try {
    localStorage.setItem(
      cacheKey(slug),
      JSON.stringify({
        data: stripOwnershipFromQueuePayload(data),
        expires: Date.now() + CACHE_TTL,
        accessStamp: accessStamp || ''
      })
    )
  } catch { /* ignore */ }
}

function clearQueueCache(slug) {
  try {
    localStorage.removeItem(cacheKey(slug))
  } catch { /* ignore */ }
}

export function GuestQueueProvider({ children, fingerprintReady, instanceSlug }) {
  const { accessStamp, refreshPublicConfig } = useGuestPublicConfig()
  const [nowPlaying, setNowPlaying] = useState(null)
  const [nowPlayingFetchedAt, setNowPlayingFetchedAt] = useState(null)
  const [displayPlaybackAnchor, setDisplayPlaybackAnchor] = useState(null)
  const [serverQueue, setServerQueue] = useState(null)
  const [queueLoading, setQueueLoading] = useState(true)

  const [votes, setVotes] = useState({})
  const [userVotes, setUserVotes] = useState({})
  const [votingEnabled, setVotingEnabled] = useState(false)
  const [downvoteEnabled, setDownvoteEnabled] = useState(true)

  const [pendingAdds, setPendingAdds] = useState([])
  const [pendingRemoves, setPendingRemoves] = useState(() => new Set())
  const [optimisticVotes, setOptimisticVotes] = useState({})

  const [queueError, setQueueError] = useState('')
  const [usingStaleCache, setUsingStaleCache] = useState(false)
  const [votesPollError, setVotesPollError] = useState('')
  const [voteError, setVoteError] = useState('')
  const [undoError, setUndoError] = useState('')
  const [undoingId, setUndoingId] = useState(null)

  const nowPlayingRef = useRef(null)
  const playbackAnchorRef = useRef(null)
  const predictionLatchRef = useRef(null)
  const votesRef = useRef({})
  const userVotesRef = useRef({})
  const serverQueueRef = useRef(null)
  nowPlayingRef.current = nowPlaying
  votesRef.current = votes
  userVotesRef.current = userVotes
  serverQueueRef.current = serverQueue

  const refreshQueue = useCallback(async () => {
    try {
      const res = await axios.get('/api/queue/current')
      setServerQueue(res.data)
      writeCache(instanceSlug, res.data, accessStamp)
      const rows = res.data?.queue || []
      setPendingAdds((prev) =>
        prev.filter((item) => {
          if (item.queue_item_id && rows.some((t) => t.queue_item_id === item.queue_item_id)) return false
          if (item.id && rows.some((t) => t.source === 'spotiqueue' && t.id === item.id)) return false
          return true
        })
      )
      setPendingRemoves((prev) => {
        if (!prev.size) return prev
        const serverIds = new Set(rows.map((t) => String(t.queue_item_id)).filter((id) => id !== 'undefined'))
        const next = new Set(prev)
        for (const id of prev) {
          if (!serverIds.has(String(id))) next.delete(id)
        }
        return next.size === prev.size ? prev : next
      })
      setQueueError('')
      setUsingStaleCache(false)
    } catch (err) {
      if (isQueueRefreshAuthError(err)) {
        clearQueueCache(instanceSlug)
        setServerQueue(null)
        setUsingStaleCache(false)
        setQueueError(err.response?.data?.error || 'Sign in or refresh the page to view the queue.')
        return
      }

      const cached = readCache(instanceSlug)
      if (cached?.data) {
        let staleOk = true
        let freshStamp = accessStamp
        if (!freshStamp) {
          try {
            const cfg = await refreshPublicConfig()
            freshStamp = queueAccessStampFromConfig(cfg)
          } catch {
            /* allow cache fallback */
          }
        }
        if (cached.accessStamp && freshStamp && cached.accessStamp !== freshStamp) {
          staleOk = false
        }

        if (staleOk) {
          setServerQueue(cached.data)
          setUsingStaleCache(true)
          setQueueError('Could not refresh the queue. Showing the last saved list.')
        } else {
          clearQueueCache(instanceSlug)
          setServerQueue(null)
          setUsingStaleCache(false)
          setQueueError('Queue settings changed. Reload the page to see the latest list.')
        }
      } else {
        setQueueError('Could not load the queue. Check your connection and try again.')
        setUsingStaleCache(false)
      }
    } finally {
      setQueueLoading(false)
    }
  }, [instanceSlug, accessStamp, refreshPublicConfig])

  const refreshNowPlaying = useCallback(async () => {
    try {
      const res = await axios.get('/api/now-playing')
      const track = res.data?.track ?? null
      const serverTime = res.data?.server_time ?? null
      const { accept } = shouldAcceptNowPlayingPoll(track, predictionLatchRef.current)
      if (!accept) return

      const prev = nowPlayingRef.current
      const clientReceivedAt = Date.now()
      const { anchor, updated } = applyPlaybackPoll(
        prev,
        track,
        playbackAnchorRef.current,
        serverTime,
        clientReceivedAt
      )
      playbackAnchorRef.current = anchor
      setDisplayPlaybackAnchor(anchor)
      setNowPlaying(track)
      nowPlayingRef.current = track
      if (updated) {
        setNowPlayingFetchedAt(clientReceivedAt)
      }
    } catch {
      /* keep last known */
    }
  }, [])

  const refreshVotes = useCallback(async () => {
    try {
      const res = await axios.get('/api/queue/votes')
      const serverVotes = res.data?.votes || {}
      const serverUserVotes = res.data?.userVotes || {}
      setVotes(serverVotes)
      setUserVotes(serverUserVotes)
      setVotingEnabled(res.data?.enabled !== false)
      setDownvoteEnabled(res.data?.downvoteEnabled !== false)
      setOptimisticVotes((prev) => {
        if (!Object.keys(prev).length) return prev
        const next = { ...prev }
        for (const [id, patch] of Object.entries(prev)) {
          const netMatch = (serverVotes[id] ?? 0) === patch.votes
          const userMatch = (serverUserVotes[id] ?? null) === (patch.userVote ?? null)
          if (netMatch && userMatch) delete next[id]
        }
        return next
      })
      setVotesPollError('')
    } catch {
      setVotesPollError('Vote counts may be out of date. Retrying automatically.')
    }
  }, [])

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshNowPlaying(), refreshQueue(), refreshVotes()])
  }, [refreshNowPlaying, refreshQueue, refreshVotes])

  const mergedQueue = useMemo(
    () => mergeQueueWithOptimistic(serverQueue?.queue || [], { pendingAdds, pendingRemoveIds: pendingRemoves }),
    [serverQueue?.queue, pendingAdds, pendingRemoves]
  )

  const { displayTrack, displayQueue, displayFetchedAt, isLatched, predictionLatch } = usePredictedPlayback(
    nowPlaying,
    nowPlayingFetchedAt,
    mergedQueue
  )

  predictionLatchRef.current = predictionLatch

  useEffect(() => {
    if (!fingerprintReady) return undefined
    refreshAll()
    const np = setInterval(refreshNowPlaying, POLL_NOW_PLAYING_MS)
    const q = setInterval(refreshQueue, POLL_QUEUE_MS)
    const v = setInterval(refreshVotes, POLL_VOTES_MS)
    return () => {
      clearInterval(np)
      clearInterval(q)
      clearInterval(v)
    }
  }, [fingerprintReady, refreshAll, refreshNowPlaying, refreshQueue, refreshVotes])

  // Poll now-playing faster while latched on a predicted track change.
  useEffect(() => {
    if (!isLatched) return undefined
    refreshNowPlaying()
    const id = setInterval(refreshNowPlaying, POLL_NOW_PLAYING_LATCH_MS)
    return () => clearInterval(id)
  }, [isLatched, refreshNowPlaying])

  const displayVotes = useMemo(
    () => applyOptimisticVotes(votes, userVotes, optimisticVotes),
    [votes, userVotes, optimisticVotes]
  )

  const upNextAll = useMemo(
    () => filterUpNext(displayQueue, displayTrack),
    [displayQueue, displayTrack]
  )

  const addTrack = useCallback(async ({ track, trackId, trackUrl, prequeueEnabled = false }) => {
    const clientId = nextOptimisticClientId()

    if (!prequeueEnabled) {
      const optimisticSource = track || {
        id: trackId || parseTrackIdFromUrl(trackUrl) || clientId,
        name: 'Queued song',
        artists: ''
      }
      setPendingAdds((prev) => [
        ...prev,
        buildOptimisticQueueItem(optimisticSource, { clientId })
      ])
    }

    try {
      const url = prequeueEnabled ? '/api/prequeue/submit' : '/api/queue/add'
      const body = trackId ? { track_id: trackId } : { track_url: trackUrl }
      const response = await axios.post(url, body)

      if (prequeueEnabled) {
        if (!response.data?.prequeue_id) {
          throw new Error('Server did not confirm your submission.')
        }
      } else if (response.data?.track) {
        const serverTrack = response.data.track
        const realId = response.data.queue_item_id
        if (realId == null) {
          throw new Error('Server did not confirm your queue entry.')
        }
        setPendingAdds((prev) =>
          prev.map((item) =>
            item._clientId === clientId
              ? buildOptimisticQueueItem(serverTrack, { clientId, queueItemId: realId })
              : item
          )
        )
        refreshQueue()
        refreshNowPlaying()
      } else if (!prequeueEnabled) {
        refreshQueue()
      }

      return { response, clientId: prequeueEnabled ? null : clientId, prequeueEnabled }
    } catch (error) {
      if (!prequeueEnabled) {
        setPendingAdds((prev) => prev.filter((item) => item._clientId !== clientId))
      }
      throw error
    }
  }, [refreshNowPlaying, refreshQueue])

  const removePendingAdd = useCallback((clientId) => {
    setPendingAdds((prev) => prev.filter((item) => item._clientId !== clientId))
  }, [])

  const undoTrack = useCallback(async (queueItemId) => {
    const removeKey = String(queueItemId)
    setUndoError('')
    setUndoingId(queueItemId)
    setPendingRemoves((prev) => new Set(prev).add(removeKey))
    try {
      await axios.post('/api/queue/undo', { queue_item_id: queueItemId })
      await refreshQueue()
    } catch (err) {
      setPendingRemoves((prev) => {
        const next = new Set(prev)
        next.delete(removeKey)
        return next
      })
      setUndoError(undoErrorMessage(err))
    } finally {
      setUndoingId(null)
    }
  }, [refreshQueue])

  const castVote = useCallback(async (queueItemId, direction) => {
    if (!fingerprintReady || !votingEnabled) return
    setVoteError('')

    const voteKey = String(queueItemId)
    const queueRow = (serverQueueRef.current?.queue || []).find(
      (t) => t?.queue_item_id != null && String(t.queue_item_id) === voteKey
    )
    if (queueRow?.is_mine === true) return
    setOptimisticVotes((prev) => {
      const patch = prev[voteKey]
      const currentUserVote =
        patch?.userVote !== undefined ? patch.userVote : userVotesRef.current[voteKey]
      const currentNet =
        patch?.votes !== undefined ? patch.votes : (votesRef.current[voteKey] ?? 0)
      const next = computeVoteToggle(currentUserVote, direction, currentNet)
      return { ...prev, [voteKey]: { userVote: next.userVote, votes: next.votes } }
    })

    try {
      const res = await axios.post('/api/queue/vote', { queue_item_id: queueItemId, direction })
      const map = res.data?.votesByQueueItem
      if (map && typeof map === 'object') {
        setVotes((prev) => {
          const normalized = { ...prev }
          for (const [id, score] of Object.entries(map)) {
            normalized[String(id)] = score
          }
          return normalized
        })
      } else {
        setVotes((prev) => ({ ...prev, [voteKey]: res.data.votes }))
      }
      setUserVotes((prev) => {
        const updated = { ...prev }
        if (res.data.userVote == null) delete updated[voteKey]
        else updated[voteKey] = res.data.userVote
        return updated
      })
      setOptimisticVotes((prev) => {
        const nextVotes = { ...prev }
        delete nextVotes[voteKey]
        return nextVotes
      })
      refreshQueue()
    } catch (err) {
      try {
        await refreshVotes()
      } catch {
        /* keep last vote maps */
      }
      setOptimisticVotes((prev) => {
        const nextVotes = { ...prev }
        delete nextVotes[voteKey]
        return nextVotes
      })
      setVoteError(err.response?.data?.error || 'Could not save your vote. Try again.')
    }
  }, [fingerprintReady, votingEnabled, refreshVotes, refreshQueue])

  const value = {
    queueLoading,
    queueError,
    usingStaleCache,
    votesPollError,
    displayTrack,
    displayFetchedAt,
    displayPlaybackAnchor,
    upNextAll,
    serverQueue,
    votes: displayVotes.votes,
    userVotes: displayVotes.userVotes,
    votingEnabled,
    downvoteEnabled,
    voteError,
    undoError,
    undoingId,
    addTrack,
    removePendingAdd,
    undoTrack,
    castVote,
    refreshAll
  }

  return (
    <GuestQueueContext.Provider value={value}>
      {children}
    </GuestQueueContext.Provider>
  )
}

export function useGuestQueue() {
  const ctx = useContext(GuestQueueContext)
  if (!ctx) throw new Error('useGuestQueue must be used within GuestQueueProvider')
  return ctx
}
