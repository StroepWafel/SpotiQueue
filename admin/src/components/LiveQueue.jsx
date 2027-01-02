import { useState, useEffect, useCallback, useRef } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import {
  Loader2,
  Music,
  SkipForward,
  ListX,
  ThumbsUp,
  Play,
  Pause,
  Trash2
} from 'lucide-react'
import { applyPlaybackPoll, getExtrapolatedProgressMs } from '@/lib/playbackProgress'
import DraggablePendingQueue from './DraggablePendingQueue'
import ConfirmDialog from './ConfirmDialog'
import CopyTrackIdButton from './CopyTrackIdButton'
import LiveQueueRowActions from './LiveQueueRowActions'
import { formatApiError, formatLiveQueueError } from '@/lib/formatApiError'
import { useUrlSectionScroll } from '@/lib/useUrlSection'

const SECTIONS = ['now-playing', 'upcoming']

const POLL_QUEUE_MS = 3000

const QUEUE_CONFIRM = {
  'clear-spotify': {
    title: 'Clear Spotify queue?',
    body: 'Clears Spotify\'s own up-next list. The current song keeps playing. SpotiQueue pending songs are not removed.',
    confirmLabel: 'Clear Spotify queue'
  },
  'clear-upcoming': {
    title: 'Clear upcoming?',
    body: 'Remove all upcoming SpotiQueue songs? This cannot be undone.',
    confirmLabel: 'Clear upcoming',
    danger: true
  }
}

function formatDuration(ms) {
  if (ms == null) return null
  const totalSec = Math.round(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function TrackArt({ src, alt }) {
  if (src) {
    return <img src={src} alt={alt} className="h-12 w-12 shrink-0 rounded object-cover" />
  }
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-muted">
      <Music className="h-5 w-5 text-muted-foreground" />
    </div>
  )
}

function NowPlayingTransport({ playing, serverTime, busy, onPlay, onPause, onSeek, onSkip }) {
  const [progress, setProgress] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [scrubbing, setScrubbing] = useState(false)
  const playingRef = useRef(playing)
  const prevPlayingRef = useRef(null)
  const playbackAnchorRef = useRef(null)

  playingRef.current = playing

  useEffect(() => {
    if (!playing) {
      setProgress(0)
      setElapsedMs(0)
      prevPlayingRef.current = null
      playbackAnchorRef.current = null
      return
    }
    const clientReceivedAt = Date.now()
    const { anchor } = applyPlaybackPoll(
      prevPlayingRef.current,
      playing,
      playbackAnchorRef.current,
      serverTime,
      clientReceivedAt
    )
    playbackAnchorRef.current = anchor
    prevPlayingRef.current = playing
    const currentMs = getExtrapolatedProgressMs(playing, playbackAnchorRef.current)
    if (playing.duration_ms) {
      setProgress((currentMs / playing.duration_ms) * 100)
    } else {
      setProgress(0)
    }
    setElapsedMs(currentMs)
  }, [
    playing?.id,
    playing?.progress_ms,
    playing?.progress_read_at,
    playing?.duration_ms,
    playing?.is_playing,
    serverTime
  ])

  useEffect(() => {
    if (!playing?.is_playing || scrubbing) return undefined
    const timer = setInterval(() => {
      const current = playingRef.current
      if (!current?.duration_ms) return
      const currentMs = getExtrapolatedProgressMs(current, playbackAnchorRef.current)
      setProgress((currentMs / current.duration_ms) * 100)
      setElapsedMs(currentMs)
    }, 500)
    return () => clearInterval(timer)
  }, [playing?.id, playing?.is_playing, playing?.duration_ms, scrubbing])

  if (!playing) return null

  const durationMs = playing.duration_ms ?? 0

  const handleSeekInput = (e) => {
    const pct = Number(e.target.value)
    setProgress(pct)
    if (durationMs) setElapsedMs((pct / 100) * durationMs)
  }

  const commitSeek = async (e) => {
    setScrubbing(false)
    if (!durationMs) return
    const pct = Number(e.target.value)
    const positionMs = Math.round((pct / 100) * durationMs)
    await onSeek(positionMs)
  }

  return (
    <div className="mt-3 space-y-3">
      {durationMs > 0 && (
        <div className="space-y-1">
          <input
            type="range"
            min={0}
            max={100}
            step={0.1}
            value={progress}
            disabled={!!busy}
            onPointerDown={() => setScrubbing(true)}
            onChange={handleSeekInput}
            onPointerUp={commitSeek}
            onKeyUp={(e) => {
              if (e.key === 'Enter') commitSeek(e)
            }}
            className="h-1.5 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Seek playback position"
          />
          <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
            <span>{formatDuration(elapsedMs) || '0:00'}</span>
            <span>{formatDuration(durationMs) || '0:00'}</span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {playing.is_playing === true && (
          <Button size="sm" variant="outline" onClick={onPause} disabled={!!busy} className="gap-1.5">
            {busy === 'pause' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Pause className="h-3.5 w-3.5" />}
            Pause
          </Button>
        )}
        {playing.is_playing !== true && (
          <Button size="sm" variant="outline" onClick={onPlay} disabled={!!busy} className="gap-1.5">
            {busy === 'play' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Resume
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onSkip} disabled={!!busy} className="gap-1.5">
          {busy === 'skip' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SkipForward className="h-3.5 w-3.5" />}
          Skip song
        </Button>
      </div>
    </div>
  )
}

function ErrorBanner({ error }) {
  if (!error) return null
  const parsed = typeof error === 'string' ? { message: error, hint: null } : error
  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
      <p>{parsed.message}</p>
      {parsed.hint ? <p className="mt-1.5 text-destructive/90">{parsed.hint}</p> : null}
    </div>
  )
}

function LiveQueue({ active = true }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const [modBusyId, setModBusyId] = useState(null)
  const [cooldownBusyId, setCooldownBusyId] = useState(null)
  const [confirmAction, setConfirmAction] = useState(null)

  const fetchQueue = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/queue')
      setData(res.data)
      setError(null)
    } catch (err) {
      setError(formatLiveQueueError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    fetchQueue()
    const interval = setInterval(fetchQueue, POLL_QUEUE_MS)
    return () => clearInterval(interval)
  }, [active, fetchQueue])

  useUrlSectionScroll(SECTIONS, { prefix: 'queue-', ready: !loading, active })

  const runAction = async (key, request) => {
    setBusy(key)
    setError(null)
    try {
      await request()
      await fetchQueue()
    } catch (err) {
      setError(formatApiError(err, { fallback: 'Action failed. Try again.' }))
    } finally {
      setBusy(null)
    }
  }

  const mergeQueuePayload = (next) => {
    if (!next || !Array.isArray(next.queue)) return
    setData((prev) => ({
      ...(prev || {}),
      currently_playing: next.currently_playing ?? prev?.currently_playing ?? null,
      queue: next.queue,
      spotiqueue_count: next.spotiqueue_count ?? prev?.spotiqueue_count,
      vote_bump: next.vote_bump ?? prev?.vote_bump,
      vote_bump_settings: next.vote_bump_settings ?? prev?.vote_bump_settings
    }))
  }

  const skip = async () => {
    setBusy('skip')
    setError(null)
    try {
      const res = await axios.post('/api/admin/queue/skip')
      if (Array.isArray(res.data?.queue)) {
        mergeQueuePayload(res.data)
      } else {
        await fetchQueue()
      }
    } catch (err) {
      setError(formatApiError(err, { fallback: 'Skip failed. Try again.' }))
      await fetchQueue()
    } finally {
      setBusy(null)
    }
  }
  const play = () => runAction('play', () => axios.post('/api/admin/queue/play'))
  const pause = () => runAction('pause', () => axios.post('/api/admin/queue/pause'))
  const seek = (positionMs) =>
    runAction('seek', () => axios.post('/api/admin/queue/seek', { position_ms: positionMs }))

  const clearUpcoming = () => setConfirmAction('clear-upcoming')

  const clearSpotifyQueue = () => setConfirmAction('clear-spotify')

  const runConfirmedAction = () => {
    if (confirmAction === 'clear-upcoming') {
      setConfirmAction(null)
      runAction('clear', () => axios.post('/api/admin/queue/clear'))
      return
    }
    if (confirmAction === 'clear-spotify') {
      setConfirmAction(null)
      runAction('clear-spotify', () => axios.post('/api/admin/queue/clear-spotify'))
    }
  }

  const removeItem = (queueItemId) =>
    runAction(`remove-${queueItemId}`, () => axios.delete(`/api/admin/queue/items/${queueItemId}`))

  const runModeration = async (queueItemId, request, { cooldown = false } = {}) => {
    if (cooldown) setCooldownBusyId(queueItemId)
    else setModBusyId(queueItemId)
    setError(null)
    try {
      await request()
      await fetchQueue()
    } catch (err) {
      setError(formatApiError(err, { fallback: 'Action failed. Try again.' }))
    } finally {
      if (cooldown) setCooldownBusyId(null)
      else setModBusyId(null)
    }
  }

  const banTrack = (queueItemId) =>
    runModeration(queueItemId, () => axios.post(`/api/admin/queue/items/${queueItemId}/ban-track`))

  const blockDevice = (queueItemId) =>
    runModeration(queueItemId, () => axios.post(`/api/admin/queue/items/${queueItemId}/block-device`))

  const forceCooldown = (queueItemId) =>
    runModeration(queueItemId, () => axios.post(`/api/admin/queue/items/${queueItemId}/force-cooldown`), {
      cooldown: true
    })

  const queue = data?.queue || []
  const pendingSpotiqueue = queue.filter((t) => t.source === 'spotiqueue' && t.status === 'pending')
  const nonPendingQueue = queue.filter((t) => !(t.source === 'spotiqueue' && t.status === 'pending'))
  const hasSpotifyTail = queue.some((t) => t.source === 'spotify')

  const handleReorder = async (orderedIds) => {
    if (busy === 'reorder') return false
    setError(null)
    setData((prev) => {
      if (!prev?.queue?.length || !orderedIds?.length) return prev
      const byId = new Map(prev.queue.filter((t) => t.queue_item_id).map((t) => [t.queue_item_id, t]))
      const reorderedPending = orderedIds.map((id) => byId.get(id)).filter(Boolean)
      if (!reorderedPending.length) return prev

      let pendingIdx = 0
      const nextQueue = prev.queue.map((track) => {
        if (track.source === 'spotiqueue' && track.status === 'pending') {
          const next = reorderedPending[pendingIdx++]
          return next || track
        }
        return track
      })
      return {
        ...prev,
        queue: nextQueue.map((track, index) => ({ ...track, position: index + 1 }))
      }
    })

    setBusy('reorder')
    try {
      await axios.post('/api/admin/queue/reorder', { ordered_ids: orderedIds })
      await fetchQueue()
      return true
    } catch (err) {
      setError(formatApiError(err, { fallback: 'Failed to reorder queue.' }))
      await fetchQueue()
      return false
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <div className="w-full">
        <Card>
          <CardContent className="py-12 text-center">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      </div>
    )
  }

  const playing = data?.currently_playing

  return (
    <div className="w-full space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Live queue</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Now playing and what&apos;s up next.
        </p>
      </div>

      {error ? <ErrorBanner error={error} /> : null}

      <Card id="queue-now-playing" className="scroll-mt-4">
        <CardContent className="p-4">
          <div className="flex items-center gap-3">
            <TrackArt src={playing?.album_art} alt={playing?.name} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-muted-foreground">
                Now playing
              </p>
              {playing ? (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="truncate font-medium flex-1">{playing.name}</p>
                    <CopyTrackIdButton trackId={playing.id} compact />
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{playing.artists}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing playing</p>
              )}
            </div>
            {playing && (
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {playing.source === 'spotiqueue' ? 'SpotiQueue' : 'Spotify'}
              </span>
            )}
          </div>
          {playing && (
            <NowPlayingTransport
              playing={playing}
              serverTime={data?.server_time ?? null}
              busy={busy}
              onPlay={play}
              onPause={pause}
              onSeek={seek}
              onSkip={skip}
            />
          )}
        </CardContent>
      </Card>

      <section id="queue-upcoming" className="scroll-mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">
          Upcoming {queue.length > 0 && `(${queue.length})`}
        </h3>
        <div className="flex flex-wrap gap-2">
          {hasSpotifyTail && (
            <Button size="sm" variant="outline" onClick={clearSpotifyQueue} disabled={!!busy} className="gap-1.5">
              {busy === 'clear-spotify' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Clear Spotify queue
            </Button>
          )}
          {pendingSpotiqueue.length > 0 && (
            <Button size="sm" variant="outline" onClick={clearUpcoming} disabled={!!busy} className="gap-1.5">
              <ListX className="h-3.5 w-3.5" />
              Clear upcoming
            </Button>
          )}
        </div>
      </div>

      {queue.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">Queue is empty</CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {pendingSpotiqueue.length > 0 && (
            <DraggablePendingQueue
              items={pendingSpotiqueue}
              busy={busy}
              modBusyId={modBusyId}
              cooldownBusyId={cooldownBusyId}
              onBanTrack={banTrack}
              onBlockDevice={blockDevice}
              onForceCooldown={forceCooldown}
              onReorder={handleReorder}
              onRemove={removeItem}
              formatDuration={formatDuration}
              TrackArt={TrackArt}
            />
          )}

          {nonPendingQueue.length > 0 && (
            <div className="space-y-2">
              {nonPendingQueue.map((track, index) => {
                const isSpotiqueue = track.source === 'spotiqueue'
                return (
                  <Card key={track.queue_item_id || `spotify-${index}`}>
                    <CardContent className="p-4">
                      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                        <span className="w-6 shrink-0" aria-hidden />
                        <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
                          {track.position ?? index + 1}
                        </span>
                        <TrackArt src={track.album_art} alt={track.name} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{track.name}</p>
                          <p className="truncate text-sm text-muted-foreground">{track.artists}</p>
                          {track.guest_label ? (
                            <p className="truncate text-xs text-muted-foreground">
                              Queued by {track.guest_label}
                            </p>
                          ) : null}
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {!isSpotiqueue && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                Spotify
                              </span>
                            )}
                            {track.starting_soon && (
                              <span
                                title="Sent to Spotify's queue. It cannot be removed or reordered."
                                className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                              >
                                Starting soon
                              </span>
                            )}
                            {isSpotiqueue && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                <ThumbsUp className="h-3 w-3" />
                                {track.vote_score > 0 ? `+${track.vote_score}` : track.vote_score}
                              </span>
                            )}
                          </div>
                        </div>
                        <LiveQueueRowActions
                          durationLabel={formatDuration(track.duration_ms) || ''}
                          trackId={track.id}
                        />
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}
      </section>

      {active && (
        <ConfirmDialog
          open={!!confirmAction}
          title={QUEUE_CONFIRM[confirmAction]?.title}
          body={QUEUE_CONFIRM[confirmAction]?.body}
          confirmLabel={QUEUE_CONFIRM[confirmAction]?.confirmLabel}
          danger={!!QUEUE_CONFIRM[confirmAction]?.danger}
          busy={!!busy}
          onConfirm={runConfirmedAction}
          onClose={() => !busy && setConfirmAction(null)}
        />
      )}
    </div>
  )
}

export default LiveQueue
