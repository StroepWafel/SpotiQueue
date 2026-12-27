import { useEffect, useState } from 'react'
import axios from '@/lib/api'
export default function SongListsPage({ fingerprintId }) {
  const [whitelist, setWhitelist] = useState([])
  const [blacklist, setBlacklist] = useState([])
  const [requestsEnabled, setRequestsEnabled] = useState(false)
  const [trackUrl, setTrackUrl] = useState('')
  const [message, setMessage] = useState('')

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
    if (!trackUrl.trim() || !fingerprintId) return
    try {
      await axios.post('/api/song-lists/guest/request', { track_url: trackUrl.trim(), fingerprint_id: fingerprintId })
      setTrackUrl('')
      setMessage('Request sent to the host.')
    } catch (err) {
      setMessage(err.response?.data?.error || 'Request failed')
    }
  }

  return (
    <div className="container max-w-2xl mx-auto px-4 py-8">
      <a href={queueHomeHref()} className="text-sm text-muted-foreground hover:underline">Back to queue</a>
      <h1 className="text-2xl font-bold mt-4 mb-6">Song lists</h1>

      {requestsEnabled && (
        <form onSubmit={requestSong} className="mb-8 space-y-2">
          <label className="text-sm font-medium">Request a song for the allow list</label>
          <input
            className="flex h-11 w-full rounded-md border px-3"
            value={trackUrl}
            onChange={(e) => setTrackUrl(e.target.value)}
            placeholder="Spotify track URL"
          />
          <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Submit request</button>
          {message && <p className="text-sm text-muted-foreground">{message}</p>}
        </form>
      )}

      <section className="mb-8">
        <h2 className="font-semibold mb-2">Allow list</h2>
        <TrackList tracks={whitelist} empty="Allow list is hidden or empty." />
      </section>
      <section>
        <h2 className="font-semibold mb-2">Block list</h2>
        <TrackList tracks={blacklist} empty="Block list is hidden or empty." />
      </section>
    </div>
  )
}

function queueHomeHref() {
  if (typeof window === 'undefined') return '/'
  const parts = window.location.pathname.split('/').filter(Boolean)
  if (!parts.length) return '/'
  return `/${parts[0]}`
}

function TrackList({ tracks, empty }) {
  if (!tracks.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y rounded-lg border">
      {tracks.map((t) => (
        <li key={t.track_id} className="flex gap-3 p-3 text-sm">
          {t.album_art && <img src={t.album_art} alt="" className="h-10 w-10 rounded object-cover" />}
          <span className="min-w-0 truncate">{t.track_name} — {t.artist_name}</span>
        </li>
      ))}
    </ul>
  )
}