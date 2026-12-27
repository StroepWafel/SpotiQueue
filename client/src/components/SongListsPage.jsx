import { useEffect, useState } from 'react'
import axios, { queueHref } from '@/lib/api'
import { ArrowLeft } from 'lucide-react'
import BrandMark from './BrandMark'
import { ThemeToggle } from './theme-toggle'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { useQueueTheme } from '../hooks/useQueueTheme'

export default function SongListsPage() {
  const [whitelist, setWhitelist] = useState([])
  const [blacklist, setBlacklist] = useState([])
  const [requestsEnabled, setRequestsEnabled] = useState(false)
  const [trackUrl, setTrackUrl] = useState('')
  const [message, setMessage] = useState('')
  useQueueTheme()

  useEffect(() => {
    Promise.all([
      axios.get('/api/config/public'),
      axios.get('/api/song-lists/guest/browse?type=whitelist').catch(() => ({ data: { tracks: [] } })),
      axios.get('/api/song-lists/guest/browse?type=blacklist').catch(() => ({ data: { tracks: [] } }))
    ]).then(([pub, w, b]) => {
      setRequestsEnabled(!!pub.data.song_requests_enabled)
      setWhitelist(w.data.tracks || [])
      setBlacklist(b.data.tracks || [])
    })
  }, [])

  async function requestSong(e) {
    e.preventDefault()
    if (!trackUrl.trim()) return
    try {
      await axios.post('/api/fingerprint/generate')
      await axios.post('/api/song-lists/guest/request', { track_url: trackUrl.trim() })
      setTrackUrl('')
      setMessage('Request sent to the host.')
    } catch (err) {
      setMessage(err.response?.data?.requires_username
        ? 'Go back to the queue and enter your name first.'
        : err.response?.data?.error || 'Request failed')
    }
  }

  return (
    <div className="product-shell flex min-h-dvh flex-col overflow-x-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <a href={queueHref()} aria-label="Back to queue" className="flex min-w-0 items-center gap-2 rounded-md">
          <BrandMark size="md" />
          <span className="truncate font-display text-sm font-semibold text-primary">SpotiQueue</span>
        </a>
        <ThemeToggle />
      </header>
      <main className="panel-enter container mx-auto w-full max-w-2xl flex-1 px-4 pb-8 pt-6">
        <a href={queueHref()} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground sm:min-h-0">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to queue
        </a>
        <h1 className="mb-6 mt-4 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Song lists</h1>

        {requestsEnabled && (
          <form onSubmit={requestSong} className="mb-8 space-y-3 rounded-xl border border-border bg-card/40 p-4 sm:p-5">
            <label htmlFor="song-request" className="block text-sm font-medium">Request a song for the allow list</label>
            <Input
              id="song-request"
              className="min-h-[44px] text-base sm:text-sm"
              value={trackUrl}
              onChange={(e) => setTrackUrl(e.target.value)}
              placeholder="Spotify track URL"
            />
            <Button type="submit" className="min-h-[44px] sm:min-h-9">Submit request</Button>
            {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
          </form>
        )}

        <section className="mb-8">
          <h2 className="mb-3 font-display text-lg font-semibold">Allow list</h2>
          <TrackList tracks={whitelist} empty="Allow list is hidden or empty." />
        </section>
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold">Block list</h2>
          <TrackList tracks={blacklist} empty="Block list is hidden or empty." />
        </section>
      </main>
    </div>
  )
}

function TrackList({ tracks, empty }) {
  if (!tracks.length) return <p className="border-t border-border pt-4 text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y divide-border border-t border-border">
      {tracks.map((t) => (
        <li key={t.track_id} className="flex items-center gap-3 py-3">
          {t.album_art && <img src={t.album_art} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />}
          <div className="min-w-0">
            <p className="truncate font-medium">{t.track_name}</p>
            <p className="truncate text-sm text-muted-foreground">{t.artist_name}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
