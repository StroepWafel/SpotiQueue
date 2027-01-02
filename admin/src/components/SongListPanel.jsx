import { useState, useEffect, useCallback, useRef } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'
import ConfirmDialog from './ConfirmDialog'
import SongListTabSettings from './SongListTabSettings'
import CopyTrackIdButton from './CopyTrackIdButton'
import { cn } from '@/lib/utils'
import { formatDisplayDateTimeFromUnixSeconds } from '@shared/formatDate'
import {
  normalizeSpotifySearchQuery,
  showClearSpotifySearchResults,
  shouldSkipDuplicateSpotifySearch
} from '@shared/spotifySearchUi.js'

const PAGE_SIZE = 50

/** Independent scroll regions on large screens (header + subtab row ≈ 11rem). */
const COLUMN_SHELL =
  'lg:flex lg:max-h-[calc(100dvh-11rem)] lg:min-h-0 lg:flex-col lg:overflow-hidden'
const COLUMN_SCROLL =
  'lg:panel-scroll-column lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-y-contain [-webkit-overflow-scrolling:touch]'

function formatTime(ts) {
  return formatDisplayDateTimeFromUnixSeconds(ts)
}

function sourceBadges({ manual, request, playlists }) {
  const badges = []
  if (manual) badges.push({ label: 'Manual', className: 'bg-accent text-accent-foreground' })
  if (request) badges.push({ label: 'Guest request', className: 'bg-primary/15 text-primary' })
  return badges
}

function SongSourceMarks({ entry, list }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {sourceBadges(entry).map((b) => (
        <span key={b.label} className={cn('rounded-full px-2 py-0.5 text-xs font-medium', b.className)}>
          {b.label}
        </span>
      ))}
      {entry.in_other_list && (
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium',
          list === 'allow'
            ? 'bg-destructive/15 text-destructive'
            : 'bg-primary/15 text-primary')}>
          {list === 'allow' ? 'Also in blacklist' : 'Also in whitelist'}
        </span>
      )}
      {entry.playlists ? (
        <span className="text-xs text-muted-foreground" title={entry.playlists}>
          {entry.playlists.length > 40 ? `${entry.playlists.slice(0, 40)}…` : entry.playlists}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Whitelist / banlist manager. mode='allow' → whitelist, mode='deny' → banlist.
 * Mirrors the exact same UI for both lists.
 */
export default function SongListPanel({ mode, active = true, layoutResetKey = '' }) {
  const list = mode === 'deny' ? 'deny' : 'allow'
  const title = list === 'deny' ? 'Banned songs' : 'Allowed songs'

  const [entries, setEntries] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')

  const [searchQuery, setSearchQuery] = useState('')
  const [lastAddSearchedQuery, setLastAddSearchedQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [isSearching, setIsSearching] = useState(false)
  const [trackIdInput, setTrackIdInput] = useState('')

  const [checkTrackId, setCheckTrackId] = useState('')
  const [checkResult, setCheckResult] = useState(null)

  const [playlists, setPlaylists] = useState([])
  const [playlistLoading, setPlaylistLoading] = useState(true)
  const [playlistInput, setPlaylistInput] = useState('')
  const [importAutoPush, setImportAutoPush] = useState(false)
  const [importing, setImporting] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState(null)

  const [detailPlaylist, setDetailPlaylist] = useState(null)
  const [detailEntries, setDetailEntries] = useState([])
  const [detailPage, setDetailPage] = useState(1)
  const [detailHasMore, setDetailHasMore] = useState(false)
  const [detailTotal, setDetailTotal] = useState(0)
  const [confirmRemoveEntry, setConfirmRemoveEntry] = useState(null)
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState(null)
  const [confirmRemovePlaylistEntry, setConfirmRemovePlaylistEntry] = useState(null)

  const seqRef = useRef(0)
  const searchResultsRef = useRef(null)
  const leftColRef = useRef(null)
  const rightColRef = useRef(null)

  useEffect(() => {
    if (!active) return
    if (leftColRef.current) leftColRef.current.scrollTop = 0
    if (rightColRef.current) rightColRef.current.scrollTop = 0
  }, [active, layoutResetKey, list])

  const notify = (text, type = 'error') => {
    setMessage(text)
    setMessageType(type)
  }

  const loadEntries = useCallback(async (targetPage = 1, qValue = debouncedQ) => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const { data } = await axios.get('/api/admin/songs', {
        params: { list, q: qValue, page: targetPage, limit: PAGE_SIZE }
      })
      if (seq !== seqRef.current) return
      setEntries(targetPage === 1 ? data.entries : (prev) => [...prev, ...data.entries])
      setTotal(data.total || 0)
      setPage(targetPage)
    } catch (e) {
      if (seq !== seqRef.current) return
      notify(e.response?.data?.error || 'Failed to load songs')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [list, debouncedQ])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 350)
    return () => clearTimeout(t)
  }, [q])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadEntries(1, debouncedQ) }, [list, debouncedQ])

  const loadPlaylists = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/admin/songs/playlists', { params: { list } })
      setPlaylists(data.playlists || [])
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to load playlists')
    } finally {
      setPlaylistLoading(false)
    }
  }, [list])

  useEffect(() => { loadPlaylists() }, [loadPlaylists])

  // Songs can be banned from other admin pages while this list stays mounted.
  const wasActive = useRef(active)
  useEffect(() => {
    if (active && !wasActive.current) {
      loadEntries(1)
      loadPlaylists()
    }
    wasActive.current = active
  }, [active, loadEntries, loadPlaylists])

  const clearAddSearchResults = () => {
    setSearchResults([])
    setLastAddSearchedQuery('')
    setMessage(null)
  }

  const onAddSearchSubmit = (e) => {
    e?.preventDefault()
    runSearch(e)
  }

  const runSearch = async (e) => {
    e?.preventDefault()
    const q = normalizeSpotifySearchQuery(searchQuery)
    if (!q) return
    if (
      shouldSkipDuplicateSpotifySearch(searchQuery, lastAddSearchedQuery, searchResults.length, isSearching)
    ) {
      return
    }
    setIsSearching(true)
    setMessage(null)
    try {
      const { data } = await axios.post('/api/admin/songs/search', { query: q })
      setSearchResults(data.tracks || [])
      setLastAddSearchedQuery(q)
      if (searchResultsRef.current) searchResultsRef.current.scrollTop = 0
      if (!data.tracks?.length) notify('No tracks found.', 'error')
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to search')
    } finally {
      setIsSearching(false)
    }
  }

  const addTrackById = async (trackId) => {
    if (!trackId) return
    setBusyId(trackId || 'manual')
    try {
      const { data } = await axios.post('/api/admin/songs', { list, track_id: trackId })
      notify(data.message || 'Song added.', data.success === false ? 'error' : 'success')
      if (data.success) {
        setTrackIdInput('')
        loadEntries(1, debouncedQ)
      }
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to add song')
    } finally {
      setBusyId(null)
    }
  }

  const removeEntry = async (trackId, skipConfirm = false) => {
    if (!skipConfirm) {
      setConfirmRemoveEntry({ trackId })
      return
    }
    try {
      await axios.delete(`/api/admin/songs/${list}/${trackId}`)
      notify('Song removed.', 'success')
      loadEntries(1, debouncedQ)
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to remove song')
    }
  }

  const runCheck = async (e) => {
    e?.preventDefault()
    if (!checkTrackId.trim()) return
    try {
      const { data } = await axios.get('/api/admin/songs/check', {
        params: { track_id: checkTrackId }
      })
      setCheckResult(data)
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to check track')
    }
  }

  const importPlaylist = async (e) => {
    e.preventDefault()
    if (!playlistInput.trim()) return
    setImporting(true)
    setMessage(null)
    try {
      const { data } = await axios.post('/api/admin/songs/playlists', {
        list_type: list,
        playlist_url: playlistInput,
        auto_push: importAutoPush
      })
      notify(data.message || 'Playlist imported.', 'success')
      setPlaylistInput('')
      setImportAutoPush(false)
      loadPlaylists()
      loadEntries(1, debouncedQ)
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to import playlist')
    } finally {
      setImporting(false)
    }
  }

  const toggleAutoPush = async (playlist, value) => {
    setBusyId(`push-${playlist.id}`)
    try {
      await axios.patch(`/api/admin/songs/playlists/${playlist.id}`, { auto_push: value })
      loadPlaylists()
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to update playlist')
    } finally {
      setBusyId(null)
    }
  }

  const syncPlaylist = async (playlist) => {
    setBusyId(`sync-${playlist.id}`)
    try {
      const { data } = await axios.post(`/api/admin/songs/playlists/${playlist.id}/sync`)
      notify(data.message || 'Playlist synced.', 'success')
      loadPlaylists()
      loadEntries(1, debouncedQ)
      if (detailPlaylist?.id === playlist.id) openPlaylist(playlist)
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to sync playlist')
    } finally {
      setBusyId(null)
    }
  }

  const deletePlaylist = async (playlist, skipConfirm = false) => {
    if (!skipConfirm) {
      setConfirmDeletePlaylist(playlist)
      return
    }
    setBusyId(`del-${playlist.id}`)
    try {
      await axios.delete(`/api/admin/songs/playlists/${playlist.id}`)
      notify('Playlist removed.', 'success')
      setDetailPlaylist(null)
      loadPlaylists()
      loadEntries(1, debouncedQ)
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to delete playlist')
    } finally {
      setBusyId(null)
    }
  }

  const openPlaylist = async (playlist, first = true) => {
    if (first) {
      setDetailPlaylist(playlist)
      setDetailEntries([])
      setDetailPage(1)
    }
    const target = first ? 1 : detailPage + 1
    try {
      const { data } = await axios.get(`/api/admin/songs/playlists/${playlist.id}/songs`, {
        params: { page: target, limit: PAGE_SIZE }
      })
      setDetailEntries(first ? data.entries : (prev) => [...prev, ...data.entries])
      setDetailPage(target)
      setDetailHasMore(data.has_more)
      setDetailTotal(data.total || 0)
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to load playlist songs')
    }
  }

  const removePlaylistEntry = async (trackId, skipConfirm = false) => {
    if (!skipConfirm) {
      setConfirmRemovePlaylistEntry({ trackId })
      return
    }
    try {
      await axios.delete(`/api/admin/songs/playlists/${detailPlaylist?.id}/songs/${trackId}`)
      openPlaylist(detailPlaylist, true)
      loadEntries(1, debouncedQ)
      loadPlaylists()
    } catch (err) {
      notify(err.response?.data?.error || 'Failed to remove song')
    }
  }

  const hasMore = page * PAGE_SIZE < total

  return (
    <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-stretch lg:gap-8">
      <div
        className={cn(
          COLUMN_SHELL,
          'lg:rounded-xl lg:border lg:border-border/70 lg:bg-card/25'
        )}
      >
        <div ref={leftColRef} className={cn(COLUMN_SCROLL, 'panel-scroll-column--left space-y-6 p-3 lg:p-4 lg:pt-3')}>
        <SongListTabSettings mode={list === 'deny' ? 'deny' : 'allow'} />
        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-1 text-lg font-semibold">Add {list === 'deny' ? 'a banned' : 'an allowed'} song</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              {list === 'deny'
                ? 'Ban a track manually by searching or pasting its ID.'
                : 'Allow a track manually by searching or pasting its ID.'}
            </p>
            <form onSubmit={onAddSearchSubmit} className="space-y-3">
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Spotify..."
                autoComplete="off"
              />
              {(() => {
                const showClearAdd = showClearSpotifySearchResults(
                  searchQuery,
                  lastAddSearchedQuery,
                  searchResults.length
                )
                return (
                  <Button
                    type={showClearAdd ? 'button' : 'submit'}
                    variant={showClearAdd ? 'outline' : 'default'}
                    disabled={showClearAdd ? isSearching : isSearching || !searchQuery.trim()}
                    className="w-full"
                    onClick={(e) => {
                      if (!showClearAdd) return
                      e.preventDefault()
                      e.stopPropagation()
                      clearAddSearchResults()
                    }}
                  >
                    {isSearching ? 'Searching...' : showClearAdd ? 'Clear results' : 'Search'}
                  </Button>
                )
              })()}
            </form>

            <div ref={searchResultsRef} className="mt-4 space-y-2">
              {searchResults.length === 0 && !isSearching && (
                <p className="py-8 text-center text-sm text-muted-foreground">Search to find tracks</p>
              )}
              {searchResults.map((track) => (
                <div key={track.id} className="flex items-center gap-3 rounded-lg border p-2.5">
                  {track.album_art && (
                    <img src={track.album_art} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {track.name}
                      {track.explicit && <span className="ml-1 rounded bg-muted px-1 text-xs">E</span>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{track.artists}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <CopyTrackIdButton trackId={track.id} compact />
                    <Button
                      size="sm"
                      variant={list === 'deny' ? 'destructive' : 'default'}
                      className="h-9 sm:h-9"
                      disabled={busyId === track.id}
                      onClick={() => addTrackById(track.id)}
                    >
                      {list === 'deny' ? 'Ban' : 'Allow'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or paste an ID
              <span className="h-px flex-1 bg-border" />
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={trackIdInput}
                onChange={(e) => setTrackIdInput(e.target.value)}
                placeholder="Spotify track ID"
                autoComplete="off"
              />
              <Button
                variant={list === 'deny' ? 'destructive' : 'default'}
                disabled={!trackIdInput.trim() || busyId === trackIdInput.trim()}
                onClick={() => addTrackById(trackIdInput.trim())}
                className="shrink-0"
              >
                {list === 'deny' ? 'Ban' : 'Allow'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-1 text-lg font-semibold">Check a song</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              See whether a track ID or URL is whitelisted or banned anywhere.
            </p>
            <form onSubmit={runCheck} className="flex items-center gap-2">
              <Input
                value={checkTrackId}
                onChange={(e) => setCheckTrackId(e.target.value)}
                placeholder="Track ID or link"
                autoComplete="off"
              />
              <Button type="submit" disabled={!checkTrackId.trim()} className="shrink-0">
                Check
              </Button>
            </form>
            {checkResult && (
              <div className="mt-4 space-y-1 rounded-lg border bg-card/50 p-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                    {checkResult.track_id}
                  </span>
                  <CopyTrackIdButton trackId={checkResult.track_id} compact variant="ghost" />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium',
                    checkResult.whitelisted ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>
                    {checkResult.whitelisted ? 'Whitelisted' : 'Not whitelisted'}
                  </span>
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium',
                    checkResult.banned ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}>
                    {checkResult.banned ? 'Banned' : 'Not banned'}
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-1 text-lg font-semibold">Playlists & albums</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Import a public Spotify playlist or album. Its songs follow the source and update on every sync.
            </p>
            <form onSubmit={importPlaylist} className="space-y-3">
              <Input
                value={playlistInput}
                onChange={(e) => setPlaylistInput(e.target.value)}
                placeholder="Spotify playlist or album URL or ID"
                autoComplete="off"
              />
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Switch
                  checked={importAutoPush}
                  onCheckedChange={setImportAutoPush}
                />
                Auto-sync every 10 min
              </label>
              <Button type="submit" disabled={importing || !playlistInput.trim()} className="w-full">
                {importing ? 'Importing...' : 'Import playlist or album'}
              </Button>
            </form>

            {playlistLoading ? (
              <p className="mt-4 text-sm text-muted-foreground">Loading playlists...</p>
            ) : playlists.length === 0 ? (
              <p className="mt-4 py-4 text-center text-sm text-muted-foreground">No playlists imported.</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {playlists.map((playlist) => (
                  <li key={playlist.id} className="rounded-lg border border-border/80 p-3">
                    <button
                      type="button"
                      onClick={() => openPlaylist(playlist, true)}
                      className="w-full text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium hover:underline">
                          {playlist.playlist_name}
                        </span>
                        {playlist.source_type === 'album' && (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Album
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {playlist.song_count} {playlist.song_count === 1 ? 'song' : 'songs'}
                      </span>
                      {playlist.last_synced_at ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          Last synced {formatTime(playlist.last_synced_at)}
                        </span>
                      ) : null}
                    </button>
                    <div className="mt-3 flex flex-col gap-3 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <label
                        className="flex items-center gap-2 text-xs text-muted-foreground"
                        title="Auto-sync every 10 min"
                      >
                        <Switch
                          checked={playlist.auto_push}
                          disabled={busyId === `push-${playlist.id}`}
                          onCheckedChange={(v) => toggleAutoPush(playlist, v)}
                        />
                        Auto-sync
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === `sync-${playlist.id}`}
                          onClick={() => syncPlaylist(playlist)}
                        >
                          {busyId === `sync-${playlist.id}` ? 'Syncing…' : 'Sync'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive"
                          disabled={busyId === `del-${playlist.id}`}
                          onClick={(e) => deletePlaylist(playlist, e.shiftKey)}
                          aria-label="Delete playlist (hold Shift to skip confirm)"
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        </div>
      </div>

      <div className={cn(COLUMN_SHELL, 'min-w-0')}>
        <div ref={rightColRef} className={cn(COLUMN_SCROLL, 'panel-scroll-column--right min-w-0')}>
      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {title} <span className="text-muted-foreground">({total})</span>
            </h2>
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by song or artist..."
              className="w-full sm:w-64"
              autoComplete="off"
            />
          </div>

          {message && (
            <p role={messageType === 'success' ? 'status' : 'alert'} className={cn('mb-4 rounded-lg p-3 text-sm',
              messageType === 'success' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive')}>
              {message}
            </p>
          )}

          {loading && entries.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">Loading songs...</div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              {q ? `No songs match "${q}".` : `No ${title.toLowerCase()} yet.`}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="block w-full table-fixed text-sm sm:table">
                  <thead className="hidden sm:table-header-group">
                    <tr className="border-b">
                      <th className="py-2 text-left font-medium w-[32%]">Song</th>
                      <th className="py-2 text-left font-medium w-[22%]">Source</th>
                      <th className="py-2 text-left font-medium w-[24%]">Added</th>
                      <th className="py-2 text-left font-medium w-[22%]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="block sm:table-row-group">
                    {entries.map((entry) => (
                      <tr key={entry.track_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b py-3 align-middle sm:table-row sm:py-0">
                        <td className="col-start-1 row-start-1 min-w-0 align-middle sm:py-2">
                          <div className="flex items-center gap-2.5">
                            {entry.album_art && (
                              <img src={entry.album_art} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium">
                                {entry.track_name || entry.track_id}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">{entry.artist_name || '-'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden min-w-0 align-middle sm:table-cell sm:py-2">
                          <SongSourceMarks entry={entry} list={list} />
                        </td>
                        <td className="hidden align-middle text-xs text-muted-foreground whitespace-nowrap sm:table-cell sm:py-2">{formatTime(entry.last_added)}</td>
                        <td className="col-start-2 row-start-1 self-center align-middle sm:py-2">
                          <div className="flex items-center justify-end gap-1.5 sm:justify-start">
                            <CopyTrackIdButton trackId={entry.track_id} compact />
                            <Button
                              size="sm"
                              variant="outline"
                              className={cn('h-9 sm:h-9', list === 'deny' ? 'text-destructive' : '')}
                              onClick={(e) => removeEntry(entry.track_id, e.shiftKey)}
                              aria-label="Remove song (hold Shift to skip confirm)"
                            >
                              Remove
                            </Button>
                          </div>
                        </td>
                        <td className="col-span-2 row-start-2 min-w-0 sm:hidden">
                          <div className={cn('flex min-w-0 flex-col gap-1', entry.album_art && 'pl-[3.125rem]')}>
                            <SongSourceMarks entry={entry} list={list} />
                            <div className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{formatTime(entry.last_added)}</div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hasMore && (
                <div className="mt-4 text-center">
                  <Button variant="outline" disabled={loading} onClick={() => loadEntries(page + 1, debouncedQ)}>
                    {loading ? 'Loading...' : 'Load more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
        </div>
      </div>

      {detailPlaylist && (
        <ConfirmDialog
          open
          title={detailPlaylist.playlist_name}
          body={`${detailTotal} songs from this playlist. Removing a song here only removes it from this playlist.`}
          confirmLabel="Done"
          cancelLabel="Close"
          onConfirm={() => setDetailPlaylist(null)}
          onClose={() => setDetailPlaylist(null)}
        >
          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto rounded-lg border">
            {detailEntries.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No songs.</p>
            ) : (
              detailEntries.map((entry) => (
                <div key={entry.track_id} className="flex items-center gap-2.5 border-b p-2 last:border-0">
                  {entry.album_art && (
                    <img src={entry.album_art} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{entry.track_name || entry.track_id}</div>
                    <div className="truncate text-xs text-muted-foreground">{entry.artist_name || '-'}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <CopyTrackIdButton trackId={entry.track_id} compact />
                    <Button size="sm" variant="ghost" className="h-9 text-destructive sm:h-9" onClick={(e) => removePlaylistEntry(entry.track_id, e.shiftKey)} aria-label="Remove from playlist (hold Shift to skip confirm)">
                      Remove
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          {detailHasMore && (
            <div className="mt-3 text-center">
              <Button size="sm" variant="outline" onClick={() => openPlaylist(detailPlaylist, false)}>
                Load more
              </Button>
            </div>
          )}
        </ConfirmDialog>
      )}

      <ConfirmDialog
        open={!!confirmRemoveEntry}
        title="Remove this song?"
        body={`Remove this song from the ${title.toLowerCase()}?`}
        confirmLabel="Remove"
        danger
        shiftHint
        onConfirm={() => { const id = confirmRemoveEntry?.trackId; setConfirmRemoveEntry(null); if (id) removeEntry(id, true) }}
        onClose={() => setConfirmRemoveEntry(null)}
      />
      <ConfirmDialog
        open={!!confirmDeletePlaylist}
        title="Delete playlist?"
        body={`Delete "${confirmDeletePlaylist?.playlist_name}" and remove its songs from the ${title.toLowerCase()}?`}
        confirmLabel="Delete playlist"
        danger
        shiftHint
        onConfirm={() => { const p = confirmDeletePlaylist; setConfirmDeletePlaylist(null); if (p) deletePlaylist(p, true) }}
        onClose={() => setConfirmDeletePlaylist(null)}
      />
      <ConfirmDialog
        open={!!confirmRemovePlaylistEntry}
        title="Remove from playlist?"
        body="Remove this song from the playlist? It may stay on the list through another source."
        confirmLabel="Remove"
        danger
        shiftHint
        onConfirm={() => { const id = confirmRemovePlaylistEntry?.trackId; setConfirmRemovePlaylistEntry(null); if (id) removePlaylistEntry(id, true) }}
        onClose={() => setConfirmRemovePlaylistEntry(null)}
      />
    </div>
  )
}