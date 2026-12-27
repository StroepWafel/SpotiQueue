import { useCallback, useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Ban, Music, Pause, Play, SkipForward, ThumbsUp, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import PageHeader from './PageHeader'
import { Card, CardContent } from './ui/card'

export default function LiveQueue() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [actionBusy, setActionBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/live-queue')
      setData(res.data)
      setError(res.data.player_error || '')
    } catch (e) {
      setError(e.response?.data?.error || e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 4000)
    return () => clearInterval(id)
  }, [refresh])

  async function runAction(path, body) {
    setActionBusy(true)
    try {
      await axios.post(path, body || {})
      await refresh()
    } catch (e) {
      setError(e.response?.data?.error || e.message)
    } finally {
      setActionBusy(false)
    }
  }

  if (loading && !data) {
    return <Card><CardContent className="py-12 text-center text-muted-foreground">Loading live queue…</CardContent></Card>
  }

  const np = data?.currently_playing
  const queue = data?.queue || []

  return (
    <div className="w-full space-y-4">
      <PageHeader title="Live queue" description="Now playing and what's up next." />

      {error && <p className="admin-error" role="alert">{error}</p>}

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-3">
            <TrackArt src={np?.album_art} />
            <div className="min-w-0 flex-1">
              <h3 className="text-xs font-semibold text-muted-foreground">Now playing</h3>
              {np ? (
                <>
                  <p className="truncate font-medium">{np.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{np.artists}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing playing on the connected Spotify device.</p>
              )}
            </div>
          </div>
          {np && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="gap-1.5" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/playback', { action: 'pause' })}>
                <Pause className="h-3.5 w-3.5" aria-hidden /> Pause
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/playback', { action: 'resume' })}>
                <Play className="h-3.5 w-3.5" aria-hidden /> Resume
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/skip')}>
                <SkipForward className="h-3.5 w-3.5" aria-hidden /> Skip
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">
          Upcoming {queue.length > 0 && `(${queue.length})`}
        </h3>
        {np && (
          <Button size="sm" variant="outline" className="gap-1.5" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/clear')}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Clear queue
          </Button>
        )}
      </div>

      {!queue.length ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">Spotify queue is empty.</CardContent>
        </Card>
      ) : (
        <ul className="space-y-2">
          {queue.map((track) => (
            <li key={`${track.id}-${track.position}`}>
              <Card>
                <CardContent className="flex items-center gap-3 p-4">
                  <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{track.position}</span>
                  <TrackArt src={track.album_art} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{track.name}</p>
                    <p className="truncate text-sm text-muted-foreground">{track.artists}</p>
                    {track.guest_queued && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Guest queued</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                          <ThumbsUp className="h-3 w-3" aria-hidden />
                          {track.votes || 0}
                          <span className="sr-only"> votes</span>
                        </span>
                      </div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    disabled={actionBusy}
                    aria-label={`Ban ${track.name}`}
                    onClick={() => runAction('/api/admin/live-queue/ban', { track_id: track.id })}
                  >
                    <Ban className="h-3.5 w-3.5" aria-hidden />
                    <span className="hidden sm:inline">Ban</span>
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TrackArt({ src }) {
  if (src) return <img src={src} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-muted">
      <Music className="h-5 w-5 text-muted-foreground" aria-hidden />
    </div>
  )
}
