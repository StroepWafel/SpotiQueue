import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import PageHeader from './PageHeader'

function BannedTracks() {
  const dialog = useDialog()
  const [tracks, setTracks] = useState([])
  const [loading, setLoading] = useState(true)
  const [newTrackId, setNewTrackId] = useState('')
  const [newReason, setNewReason] = useState('')
  const [adding, setAdding] = useState(false)
  const [invalid, setInvalid] = useState(false)

  useEffect(() => { loadBannedTracks() }, [])

  const loadBannedTracks = async () => {
    try {
      const response = await axios.get('/api/admin/banned-tracks')
      setTracks(response.data.tracks)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  const addBannedTrack = async (e) => {
    e.preventDefault()
    if (adding) return
    if (!newTrackId.trim()) {
      setInvalid(true)
      return
    }
    setAdding(true)
    try {
      await axios.post('/api/admin/banned-tracks', { track_id: newTrackId, reason: newReason || null })
      setNewTrackId('')
      setNewReason('')
      loadBannedTracks()
    } catch (e) { dialog.alert('Could not ban this track', e.response?.data?.error || 'Try again in a moment.') }
    finally { setAdding(false) }
  }

  const removeBannedTrack = async (trackId) => {
    if (!(await dialog.confirm({ title: 'Unban this track?', body: 'Guests will be able to queue it again.', confirmLabel: 'Unban', danger: true }))) return
    try {
      await axios.delete(`/api/admin/banned-tracks/${trackId}`)
      loadBannedTracks()
    } catch (e) { dialog.alert('Could not unban this track', 'Try again in a moment.') }
  }

  const formatTime = (ts) => ts ? new Date(ts * 1000).toLocaleString() : 'Unknown'

  if (loading) return <Card><CardContent className="py-12 text-center text-muted-foreground">Loading banned tracks...</CardContent></Card>

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Banned tracks" description="Stop guests from queueing specific songs." />
      <Card>
        <CardContent className="pt-6">
          <h3 className="mb-4 text-lg font-semibold">Ban a track</h3>
          <form noValidate onSubmit={addBannedTrack} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ban-track-id" className="mb-1.5 block text-sm font-medium">Spotify track ID</label>
                <Input
                  id="ban-track-id"
                  value={newTrackId}
                  onChange={(e) => { setNewTrackId(e.target.value); setInvalid(false) }}
                  placeholder="e.g. 4uLU6hMCjMI75M1A2tKUQC"
                  aria-invalid={invalid}
                  aria-describedby={invalid ? 'ban-track-error' : undefined}
                  className={invalid ? 'field-shake font-mono' : 'font-mono'}
                />
                {invalid && <p id="ban-track-error" role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">Enter a Spotify track ID.</p>}
              </div>
              <div>
                <label htmlFor="ban-reason" className="mb-1.5 block text-sm font-medium">Reason (optional)</label>
                <Input id="ban-reason" value={newReason} onChange={(e) => setNewReason(e.target.value)} placeholder="e.g. Meme song" />
              </div>
            </div>
            <Button type="submit" disabled={adding}>{adding ? 'Banning…' : 'Ban track'}</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <h3 className="mb-4 text-lg font-semibold">Banned ({tracks.length})</h3>
          {tracks.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">No banned tracks</div>
          ) : (
            <ul className="divide-y rounded-lg border border-border">
              {tracks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-3">
                  <div className="min-w-0">
                    <p className="break-all font-mono text-xs">{t.track_id}</p>
                    {t.reason && <p className="mt-1 break-words text-sm">{t.reason}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">Banned {formatTime(t.created_at)}</p>
                  </div>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => removeBannedTrack(t.track_id)}>Unban</Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default BannedTracks
