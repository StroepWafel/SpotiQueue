import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'

export default function SongLists() {
  const [playlists, setPlaylists] = useState([])
  const [requests, setRequests] = useState([])
  const [name, setName] = useState('')
  const [listType, setListType] = useState('whitelist')
  const [importUrl, setImportUrl] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [tracks, setTracks] = useState([])
  const [trackUrl, setTrackUrl] = useState('')

  async function loadPlaylists() {
    const res = await axios.get('/api/admin/song-lists/playlists')
    setPlaylists(res.data.playlists || [])
  }

  async function loadRequests() {
    const res = await axios.get('/api/admin/song-lists/requests')
    setRequests(res.data.requests || [])
  }

  useEffect(() => {
    loadPlaylists().catch(console.error)
    loadRequests().catch(console.error)
  }, [])

  async function createPlaylist(e) {
    e.preventDefault()
    await axios.post('/api/admin/song-lists/playlists', { name, list_type: listType })
    setName('')
    await loadPlaylists()
  }

  async function openPlaylist(id) {
    setSelectedId(id)
    const res = await axios.get(`/api/admin/song-lists/playlists/${id}/tracks`)
    setTracks(res.data.tracks || [])
  }

  async function addTrack() {
    if (!selectedId || !trackUrl.trim()) return
    await axios.post(`/api/admin/song-lists/playlists/${selectedId}/tracks`, { track_url: trackUrl.trim() })
    setTrackUrl('')
    await openPlaylist(selectedId)
    await loadPlaylists()
  }

  async function importSpotify() {
    if (!selectedId || !importUrl.trim()) return
    await axios.post(`/api/admin/song-lists/playlists/${selectedId}/import-spotify`, {
      spotify_url: importUrl.trim()
    })
    setImportUrl('')
    await openPlaylist(selectedId)
    await loadPlaylists()
  }

  async function reviewRequest(id, action) {
    await axios.post(`/api/admin/song-lists/requests/${id}/${action}`)
    await loadRequests()
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold mb-4">Song lists</h2>
          <form onSubmit={createPlaylist} className="flex flex-col sm:flex-row gap-2 mb-4">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="List name" required className="sm:max-w-xs" />
            <select value={listType} onChange={(e) => setListType(e.target.value)} className="h-10 rounded-md border px-3 text-sm">
              <option value="whitelist">Whitelist</option>
              <option value="blacklist">Blacklist</option>
            </select>
            <Button type="submit">Create</Button>
          </form>
          <ul className="divide-y">
            {playlists.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <button type="button" className="text-left hover:underline" onClick={() => openPlaylist(p.id)}>
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground ml-2">{p.list_type} · {p.track_count} tracks</span>
                </button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await axios.delete(`/api/admin/song-lists/playlists/${p.id}`)
                    if (selectedId === p.id) setSelectedId(null)
                    await loadPlaylists()
                  }}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {selectedId && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <h3 className="font-semibold">Tracks</h3>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input value={trackUrl} onChange={(e) => setTrackUrl(e.target.value)} placeholder="Spotify track URL" className="sm:flex-1" />
              <Button type="button" onClick={addTrack}>Add track</Button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input value={importUrl} onChange={(e) => setImportUrl(e.target.value)} placeholder="Import Spotify playlist URL" className="sm:flex-1" />
              <Button type="button" variant="outline" onClick={importSpotify}>Import playlist</Button>
            </div>
            <ul className="divide-y max-h-80 overflow-y-auto">
              {tracks.map((t) => (
                <li key={t.id} className="py-2 text-sm flex justify-between gap-2">
                  <span className="truncate">{t.track_name} — {t.artist_name}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await axios.delete(`/api/admin/song-lists/playlists/${selectedId}/tracks/${t.track_id}`)
                      await openPlaylist(selectedId)
                      await loadPlaylists()
                    }}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold mb-3">Guest requests</h2>
          {!requests.length ? (
            <p className="text-sm text-muted-foreground">No pending requests.</p>
          ) : (
            <ul className="divide-y">
              {requests.map((r) => (
                <li key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                  <span className="text-sm">{r.track_name} — {r.artist_name}</span>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => reviewRequest(r.id, 'approve')}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => reviewRequest(r.id, 'decline')}>Decline</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}