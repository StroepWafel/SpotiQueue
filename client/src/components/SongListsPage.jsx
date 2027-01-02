import { useState, useEffect, useRef, useCallback } from 'react'
import axios, { queueHref as buildQueueHref } from '@/lib/api'
import usePageTitle from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import BrandMark from '@/components/BrandMark'
import { applyQueueTheme, clearQueueTheme } from '@/lib/queueTheme'
import {
  normalizeSpotifySearchQuery,
  showClearSpotifySearchResults,
  shouldSkipDuplicateSpotifySearch
} from '@shared/spotifySearchUi.js'

const PAGE_SIZE = 50

function SnapSlider({ value, onChange, leftLabel, rightLabel }) {
  const trackRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [dragPct, setDragPct] = useState(null)

  const posFromEvent = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return 0.5
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }

  const startDrag = (e) => {
    e.preventDefault()
    setDragging(true)
    const pct = posFromEvent(e.clientX)
    setDragPct(pct)
  }

  useEffect(() => {
    if (!dragging) return undefined
    const move = (e) => {
      const pct = posFromEvent(e.clientX)
      setDragPct(pct)
      if (Math.abs(pct - 0.5) >= 0.22) onChange?.(pct < 0.5 ? 0 : 1)
    }
    const up = () => {
      setDragging(false)
      setDragPct(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging])

  const thumbPct = dragging && dragPct !== null ? dragPct : value === 0 ? 0 : 1
  const pct = Math.max(0, Math.min(1, thumbPct))

  const jumpSide = (side) => {
    onChange?.(side === 0 ? 0 : 1)
  }

  return (
    <div
      ref={trackRef}
      className="relative h-12 w-full cursor-pointer select-none touch-none overflow-hidden rounded-full border border-border/80 bg-muted/60"
      role="slider"
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      aria-valuetext={value === 0 ? leftLabel : rightLabel}
      tabIndex={0}
      onPointerDown={startDrag}
      onClick={(e) => {
        const pct = posFromEvent(e.clientX)
        jumpSide(pct < 0.5 ? 0 : 1)
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'Home') jumpSide(0)
        else if (e.key === 'ArrowRight' || e.key === 'End') jumpSide(1)
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-1.5 rounded-full bg-primary shadow-md transition-[left,width] duration-150 ease-out"
        style={{
          left: `${pct * 50}%`,
          width: '50%',
          origin: 'left center'
        }}
      />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 z-10 flex w-1/2 items-center justify-center text-sm font-semibold transition-colors',
          value === 0 ? 'text-primary-foreground' : 'text-muted-foreground'
        )}
      >
        {leftLabel}
      </span>
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 left-1/2 z-10 flex w-1/2 items-center justify-center text-sm font-semibold transition-colors',
          value === 1 ? 'text-primary-foreground' : 'text-muted-foreground'
        )}
      >
        {rightLabel}
      </span>
    </div>
  )
}

function TrackRow({ entry }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-border/80 p-3">
      {entry.album_art ? (
        <img src={entry.album_art} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
      ) : (
        <div className="h-12 w-12 shrink-0 rounded-lg bg-muted" aria-hidden />
      )}
      <div className="min-w-0">
        <div className="truncate font-medium">{entry.track_name || entry.track_id}</div>
        {entry.artist_name && <div className="truncate text-sm text-muted-foreground">{entry.artist_name}</div>}
      </div>
    </li>
  )
}

export default function SongListsPage() {
  const queueHref = buildQueueHref()
  const [list, setList] = useState(0) // 0 = allow, 1 = deny
  const [whitelistVisible, setWhitelistVisible] = useState(false)
  const [blacklistVisible, setBlacklistVisible] = useState(false)
  const [listsAvailable, setListsAvailable] = useState(false)
  const [configLoaded, setConfigLoaded] = useState(false)
  const [entries, setEntries] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [searchQ, setSearchQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [requestsEnabled, setRequestsEnabled] = useState(false)
  const [instanceName, setInstanceName] = useState('')

  const [reqQuery, setReqQuery] = useState('')
  const [reqLastSearchedQuery, setReqLastSearchedQuery] = useState('')
  const [reqResults, setReqResults] = useState([])
  const [reqSearching, setReqSearching] = useState(false)
  const [requestingId, setRequestingId] = useState(null)
  const [reqMessage, setReqMessage] = useState(null)

  const listRef = useRef(null)
  const seqRef = useRef(0)

  const activeList = list === 0 ? 'allow' : 'deny'
  const title = list === 0 ? 'Whitelisted songs' : 'Banned songs'

  useEffect(() => {
    axios.get('/api/config/public')
      .then(({ data }) => {
        setRequestsEnabled(!!data.song_requests_enabled)
        setInstanceName(data.instance_name || '')
        const wlVis = data.song_whitelist_visible !== false
        const blVis = data.song_blacklist_visible !== false
        setWhitelistVisible(wlVis)
        setBlacklistVisible(blVis)
        setListsAvailable(wlVis || blVis)
        if (wlVis) setList(0)
        else if (blVis) setList(1)
        const theme = data.theme
        if (theme?.enabled && theme.colors) {
          applyQueueTheme(theme.colors)
        } else {
          clearQueueTheme()
        }
      })
      .catch(() => {})
      .finally(() => setConfigLoaded(true))
  }, [])

  const load = useCallback(async (targetPage, qValue) => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const { data } = await axios.get('/api/songs', {
        params: { list: activeList, q: qValue, page: targetPage, limit: PAGE_SIZE }
      })
      if (seq !== seqRef.current) return
      const next = Array.isArray(data.entries) ? data.entries : []
      setEntries(targetPage === 1 ? next : (prev) => [...prev, ...next])
      setTotal(data.total || 0)
      setPage(targetPage)
      setHasMore(!!data.has_more)
    } catch {
      if (seq === seqRef.current) setEntries([])
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [activeList])

  useEffect(() => {
    const t = setTimeout(() => setDebounced(searchQ), 300)
    return () => clearTimeout(t)
  }, [searchQ])

  useEffect(() => {
    if (listsAvailable) load(1, debounced)
  }, [load, debounced, listsAvailable])

  usePageTitle(instanceName ? `${instanceName} songs` : 'Songs')

  const handleListScroll = () => {
    const el = listRef.current
    if (!el || !hasMore || loading) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) {
      load(page + 1, debounced)
    }
  }

  const switchList = (next) => {
    if (next === list) return
    if (next === 0 && !whitelistVisible) return
    if (next === 1 && !blacklistVisible) return
    seqRef.current += 1
    setList(next)
  }

  const clearReqSearchResults = () => {
    setReqResults([])
    setReqLastSearchedQuery('')
    setReqMessage(null)
  }

  const onReqSearchSubmit = (e) => {
    e.preventDefault()
    handleReqSearch(e)
  }

  const handleReqSearch = async (e) => {
    e.preventDefault()
    const q = normalizeSpotifySearchQuery(reqQuery)
    if (!q) return
    if (shouldSkipDuplicateSpotifySearch(reqQuery, reqLastSearchedQuery, reqResults.length, reqSearching)) {
      return
    }
    setReqSearching(true)
    setReqMessage(null)
    try {
      const { data } = await axios.post('/api/songs/search', { query: q })
      setReqResults(data.tracks || [])
      setReqLastSearchedQuery(q)
      if (!data.tracks?.length) setReqMessage({ kind: 'error', text: 'No tracks found. Try another search.' })
    } catch (err) {
      setReqMessage({ kind: 'error', text: err.response?.data?.error || 'Failed to search.' })
    } finally {
      setReqSearching(false)
    }
  }

  const handleRequest = async (track) => {
    setRequestingId(track.id)
    setReqMessage(null)
    try {
      const { data } = await axios.post('/api/songs/requests', { track_id: track.id })
      setReqMessage({ kind: 'success', text: data.message || 'Song request sent!' })
      setReqResults((prev) => prev.filter((t) => t.id !== track.id))
    } catch (err) {
      setReqMessage({ kind: 'error', text: err.response?.data?.error || 'Failed to request song.' })
    } finally {
      setRequestingId(null)
    }
  }

  return (
    <div className="product-shell flex min-h-[100dvh] flex-col bg-background">
      <header className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <div className="flex min-w-0 items-center gap-2">
          <BrandMark size="sm" />
          <span className="truncate font-display text-sm font-semibold text-primary">
            {instanceName ? `${instanceName} · Songs` : 'Songs'}
          </span>
        </div>
        <a
          href={queueHref}
          className="shrink-0 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
        >
          Queue
        </a>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-10 pt-5">
        <h1 className="mb-1 font-display text-2xl font-semibold tracking-tight">Songs</h1>

        {!configLoaded ? (
          <p className="mb-5 text-sm text-muted-foreground">Loading...</p>
        ) : !listsAvailable ? (
          <p className="mb-5 text-sm text-muted-foreground" role="status">
            Song lists are not shared with guests on this queue.
          </p>
        ) : (
          <>
            <p className="mb-5 text-sm text-muted-foreground">
              {list === 0
                ? 'Songs the host has whitelisted on this queue.'
                : 'Songs the host has blocked from this queue.'}
            </p>
            {whitelistVisible && blacklistVisible ? (
              <SnapSlider
                value={list}
                onChange={switchList}
                leftLabel="Whitelisted"
                rightLabel="Banned"
              />
            ) : null}

        <div className="mt-5">
          <input
            type="search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={`Search ${title.toLowerCase()}...`}
            className="flex min-h-[44px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            autoComplete="off"
          />
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          {loading && entries.length === 0
            ? 'Loading...'
            : `${entries.length} of ${total} ${total === 1 ? 'song' : 'songs'} shown${searchQ ? ` for "${searchQ}"` : ''}`}
        </p>

        {!loading && entries.length === 0 ? (
          <div className="mt-10 rounded-xl border border-border/80 py-14 text-center text-sm text-muted-foreground">
            {searchQ ? `No ${title.toLowerCase()} match "${searchQ}".` : `No ${title.toLowerCase()} yet.`}
          </div>
        ) : (
          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="mt-4 max-h-[70dvh] overflow-y-auto overscroll-contain rounded-xl border border-border/80 pb-2"
          >
            <ul className="space-y-2 p-2">
              {entries.map((entry) => (
                <TrackRow key={entry.track_id} entry={entry} />
              ))}
            </ul>
            {loading && <p className="py-3 text-center text-xs text-muted-foreground">Loading more...</p>}
            {hasMore && (
              <button
                type="button"
                onClick={() => load(page + 1, debounced)}
                className="block w-full py-3 text-center text-xs text-muted-foreground hover:text-foreground"
              >
                Load more
              </button>
            )}
          </div>
        )}

        {hasMore && (
          <div className="mt-3 text-center text-xs text-muted-foreground">
            Scroll for more songs
          </div>
        )}

        {requestsEnabled && (
          <section className="mt-12 rounded-2xl border border-border/80 bg-card/40 p-4 sm:p-5" aria-label="Request a song">
            <h2 className="font-display text-lg font-semibold">Request a song</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Not on the list? Ask the host to add it to the whitelist.
            </p>
            <form onSubmit={onReqSearchSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="search"
                value={reqQuery}
                onChange={(e) => setReqQuery(e.target.value)}
                placeholder="Search Spotify..."
                className="h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-w-0 sm:flex-1"
                autoComplete="off"
              />
              {(() => {
                const showClearReq = showClearSpotifySearchResults(
                  reqQuery,
                  reqLastSearchedQuery,
                  reqResults.length
                )
                return (
                  <button
                    type={showClearReq ? 'button' : 'submit'}
                    disabled={showClearReq ? reqSearching : reqSearching || !reqQuery.trim()}
                    className={cn(
                      'inline-flex h-11 shrink-0 items-center justify-center rounded-md px-4 py-2 text-sm font-medium touch-manipulation disabled:opacity-50 sm:h-9',
                      showClearReq
                        ? 'border border-input bg-background hover:bg-accent'
                        : 'bg-primary text-primary-foreground hover:bg-primary/90'
                    )}
                    onClick={(e) => {
                      if (!showClearReq) return
                      e.preventDefault()
                      e.stopPropagation()
                      clearReqSearchResults()
                    }}
                  >
                    {reqSearching ? 'Searching...' : showClearReq ? 'Clear results' : 'Search'}
                  </button>
                )
              })()}
            </form>

            {reqMessage && (
              <p className={cn(
                'mt-4 rounded-lg p-3 text-sm',
                reqMessage.kind === 'success' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'
              )}>
                {reqMessage.text}
              </p>
            )}

            {reqResults.length > 0 && (
              <ul className="mt-4 space-y-2">
                {reqResults.map((track) => (
                  <li key={track.id} className="flex items-center gap-3 rounded-xl border border-border/80 p-3">
                    {track.album_art ? (
                      <img src={track.album_art} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <div className="h-12 w-12 shrink-0 rounded-lg bg-muted" aria-hidden />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {track.name}
                        {track.explicit && <span className="ml-1 rounded bg-muted px-1 text-xs">E</span>}
                      </div>
                      <div className="truncate text-sm text-muted-foreground">{track.artists}</div>
                    </div>
                    <button
                      type="button"
                      disabled={requestingId === track.id}
                      onClick={() => handleRequest(track)}
                      className="shrink-0 rounded-md border border-input bg-background px-3 py-2 text-xs font-medium hover:bg-accent disabled:opacity-50 touch-manipulation min-h-[40px]"
                    >
                      Request
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
          </>
        )}
      </main>
    </div>
  )
}