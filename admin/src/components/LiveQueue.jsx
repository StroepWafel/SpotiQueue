import { useCallback, useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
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

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

      <Card>
        <CardContent className="pt-6 space-y-4">
          <MotionRow title="Now playing">
            {np ? (
              <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
                {np.album_art && <img src={np.album_art} alt="" className="h-20 w-20 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{np.name}</div>
                  <div className="text-sm text-muted-foreground truncate">{np.artists}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/skip')}>Skip</Button>
                  <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/playback', { action: 'pause' })}>Pause</Button>
                  <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/playback', { action: 'resume' })}>Resume</Button>
                  <Button size="sm" variant="destructive" disabled={actionBusy} onClick={() => runAction('/api/admin/live-queue/clear')}>Clear queue</Button>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">Nothing playing on the connected Spotify device.</p>
            )}
          </MotionRow>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold mb-3">Up next</h2>
          {!data?.queue?.length ? (
            <p className="text-sm text-muted-foreground">Spotify queue is empty.</p>
          ) : (
            <ul className="divide-y">
              {data.queue.map((track) => (
                <li key={`${track.id}-${track.position}`} className="flex flex-col sm:flex-row gap-2 sm:items-center py-3">
                  <div className="text-xs text-muted-foreground w-8">#{track.position}</div>
                  {track.album_art && <img src={track.album_art} alt="" className="h-12 w-12 rounded object-cover shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{track.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{track.artists}</div>
                    {track.guest_queued && (
                      <div className="text-xs text-primary mt-0.5">Guest queued · {track.votes || 0} votes</div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionBusy}
                    onClick={() => runAction('/api/admin/live-queue/ban', { track_id: track.id })}
                  >
                    Ban
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function MotionRow({ title, children }) {
  return (
    <div>
      <h2 className="text-lg font-semibold mb-3">{title}</h2>
      {children}
    </div>
  )
}