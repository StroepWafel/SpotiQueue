import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'
import PageHeader from './PageHeader'
import { useDialog } from './DialogProvider'
import { cn } from '@/lib/utils'

export default function SongLists() {
  const dialog = useDialog()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e.response?.data?.error || 'Something went wrong. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  function createPlaylist(e) {
    e.preventDefault()
    run(async () => {
      await axios.post('/api/admin/song-lists/playlists', { name, list_type: listType })
      setName('')
      await loadPlaylists()
    })
  }

  async function openPlaylist(id) {
    setSelectedId(id)
    const res = await axios.get(`/api/admin/song-lists/playlists/${id}/tracks`)
    setTracks(res.data.tracks || [])
  }

  function addTrack(e) {
    e.preventDefault()
    if (!selectedId || !trackUrl.trim()) return
    run(async () => {
      await axios.post(`/api/admin/song-lists/playlists/${selectedId}/tracks`, { track_url: trackUrl.trim() })
      setTrackUrl('')
      await openPlaylist(selectedId)
      await loadPlaylists()
    })
  }

  function importSpotify(e) {
    e.preventDefault()
    if (!selectedId || !importUrl.trim()) return
    run(async () => {
      await axios.post(`/api/admin/song-lists/playlists/${selectedId}/import-spotify`, {
        spotify_url: importUrl.trim()
      })
      setImportUrl('')
      await openPlaylist(selectedId)
      await loadPlaylists()
    })
  }

  function reviewRequest(id, action) {
    run(async () => {
      await axios.post(`/api/admin/song-lists/requests/${id}/${action}`)
      await loadRequests()
    })
  }

  async function deletePlaylist(p) {
    if (!(await dialog.confirm({ title: `Delete ${p.name}?`, body: 'This removes the list and the tracks in it.', confirmLabel: 'Delete', danger: true }))) return
    run(async () => {
      await axios.delete(`/api/admin/song-lists/playlists/${p.id}`)
      if (selectedId === p.id) setSelectedId(null)
      await loadPlaylists()
    })
  }

  const selected = playlists.find((p) => p.id === selectedId)

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Song lists" description="Build whitelists and blacklists, then turn them on in Configuration." />
      {error && <p className="admin-error" role="alert">{error}</p>}
      <Card>
        <CardContent className="space-y-4 pt-6">
          <h3 className="text-lg font-semibold">Your lists</h3>
          <form onSubmit={createPlaylist} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="list-name" className="mb-1.5 block text-sm font-medium">List name</label>
              <Input id="list-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="list-type" className="mb-1.5 block text-sm font-medium">Type</label>
              <select id="list-type" value={listType} onChange={(e) => setListType(e.target.value)} className="admin-select sm:w-auto">
                <option value="whitelist">Whitelist</option>
                <option value="blacklist">Blacklist</option>
              </select>
            </div>
            <Button type="submit" disabled={busy}>Create list</Button>
          </form>
          {playlists.length === 0 ? (
            <p className="text-sm text-muted-foreground">No song lists yet.</p>
          ) : (
            <ul className="space-y-2">
              {playlists.map((p) => (
                <li key={p.id} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 transition-colors', selectedId === p.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/60')}>
                  <button type="button" aria-pressed={selectedId === p.id} className="min-h-10 min-w-0 flex-1 text-left" onClick={() => run(() => openPlaylist(p.id))}>
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block text-xs capitalize text-muted-foreground">{p.list_type} · {p.track_count} tracks</span>
                  </button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => deletePlaylist(p)}>Delete</Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {selectedId && (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h3 className="truncate text-lg font-semibold">{selected ? `Tracks in ${selected.name}` : 'Tracks'}</h3>
            <form onSubmit={addTrack}>
              <label htmlFor="list-track-url" className="mb-1.5 block text-sm font-medium">Spotify track URL</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="list-track-url" value={trackUrl} onChange={(e) => setTrackUrl(e.target.value)} placeholder="https://open.spotify.com/track/…" className="sm:flex-1" />
                <Button type="submit" variant="outline" disabled={busy || !trackUrl.trim()}>Add track</Button>
              </div>
            </form>
            <form onSubmit={importSpotify}>
              <label htmlFor="list-import-url" className="mb-1.5 block text-sm font-medium">Spotify playlist URL</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="list-import-url" value={importUrl} onChange={(e) => setImportUrl(e.target.value)} placeholder="https://open.spotify.com/playlist/…" className="sm:flex-1" />
                <Button type="submit" variant="outline" disabled={busy || !importUrl.trim()}>Import playlist</Button>
              </div>
            </form>
            {tracks.length === 0 ? (
              <p className="text-sm text-muted-foreground">This list is empty.</p>
            ) : (
              <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border border-border">
                {tracks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{t.track_name}</p>
                      <p className="truncate text-xs text-muted-foreground">{t.artist_name}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => run(async () => {
                        await axios.delete(`/api/admin/song-lists/playlists/${selectedId}/tracks/${t.track_id}`)
                        await openPlaylist(selectedId)
                        await loadPlaylists()
                      })}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6">
          <h3 className="mb-3 text-lg font-semibold">Guest requests</h3>
          {!requests.length ? (
            <p className="text-sm text-muted-foreground">No pending requests.</p>
          ) : (
            <ul className="divide-y rounded-lg border border-border">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-col justify-between gap-2 px-3 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-medium">{r.track_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{r.artist_name}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => reviewRequest(r.id, 'approve')}>Approve</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => reviewRequest(r.id, 'decline')}>Decline</Button>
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
