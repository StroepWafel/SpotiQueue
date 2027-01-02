import { useState, useEffect, useRef, useCallback } from 'react'
import axios, { queueHref } from '@/lib/api'
import { QRCodeSVG } from 'qrcode.react'
import { Music, ChevronUp, ChevronDown, WifiOff, GripHorizontal, ArrowLeft, Sun, Moon } from 'lucide-react'
import BrandMark from './BrandMark'
import { useTheme } from './theme-provider'
import { useAuraColor } from '../hooks/useAuraColor'
import { applyQueueTheme, clearQueueTheme } from '../lib/queueTheme'
import { cn } from '@/lib/utils'
import { SPONSOR_URL } from '../../../shared/donation.js'
import { isGuestDonationSeen, markGuestDonationSeen } from '../../../shared/donationGuest.js'

const QR_SIZE_KEY = 'spotiqueue-display-qr-size'
const MIN_QR = 15
const MAX_QR = 50

const POLL_NOW_PLAYING_MS = 3000
const POLL_QUEUE_MS = 8000
const POLL_VOTES_MS = 10000
/** Spotify progress_ms + client extrapolation often lags real audio; nudge lyric line earlier (ms). */
const LYRIC_SYNC_OFFSET_MS = -220

function computeLyricLineIndex(lines, currentMs) {
  if (!lines?.length) return 0
  const t = Math.max(0, currentMs)
  let idx = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    const lineStartMs = lines[i].startTimeMs ?? 0
    if (t >= lineStartMs) {
      idx = i
      break
    }
  }
  return idx
}

function formatDuration(ms) {
  if (!ms || !Number.isFinite(ms)) return '0:00'
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`
}

function ProgressBar({ progress, auraColor }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/15">
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(Math.max(progress, 0), 100)}%`,
          backgroundColor: auraColor ? `rgb(${auraColor})` : 'hsl(var(--primary))',
          transition: 'width 500ms'
        }}
      />
    </div>
  )
}

function QrCodeScaled({ value }) {
  const hostRef = useRef(null)
  const [platePx, setPlatePx] = useState(96)

  useEffect(() => {
    const pill = hostRef.current?.parentElement
    if (!pill) return undefined
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0]?.contentRect ?? {}
      if (width > 0 && height > 0) setPlatePx(Math.max(56, Math.floor(Math.min(height, width * 0.55))))
    })
    ro.observe(pill)
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={hostRef} className="shrink-0 rounded-2xl bg-white p-2 shadow-lg shadow-black/20" style={{ width: platePx, height: platePx }}>
      <QRCodeSVG value={value} size={platePx - 16} />
    </div>
  )
}

function AlbumArt({ src, alt, size = 'lg', auraColor }) {
  const [error, setError] = useState(false)
  /* Bigscreen: scale with viewport (vmin/vh) so 1080p TVs stay compact; cap max on large screens */
  const sizeClass = size === 'lg'
    ? 'max-w-full w-[min(18rem,min(70vw,22dvh))] h-[min(18rem,min(70vw,22dvh))] sm:w-[min(18rem,min(70vw,32vh))] sm:h-[min(18rem,min(70vw,32vh))] max-h-[min(36vh,18rem)] aspect-square rounded-3xl'
    : 'h-10 w-10 sm:h-12 sm:w-12 rounded-xl'
  const iconSize = size === 'lg' ? 'h-[min(3.5rem,9vmin)] w-[min(3.5rem,9vmin)]' : 'h-5 w-5'

  if (!src || error) {
    return (
      <div className={`${sizeClass} flex flex-shrink-0 items-center justify-center bg-foreground/10`}>
        <Music className={`${iconSize} text-muted-foreground`} aria-hidden />
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt || 'Album art'}
      className={`${sizeClass} flex-shrink-0 object-cover ${size === 'lg' ? 'shadow-2xl' : ''}`}
      style={auraColor ? { boxShadow: `0 0 60px rgba(${auraColor}, 0.5)` } : {}}
      onError={() => setError(true)}
    />
  )
}

const PILL = 'rounded-3xl border border-foreground/10 bg-foreground/[0.04]'

export default function Display() {
  const [nowPlaying, setNowPlaying] = useState(null)
  const [upNext, setUpNext] = useState([])
  const [votes, setVotes] = useState({})
  const [connected, setConnected] = useState(true)
  const [progress, setProgress] = useState(0)
  const [initialized, setInitialized] = useState(false)
  const [votingEnabled, setVotingEnabled] = useState(false)
  const [auraEnabled, setAuraEnabled] = useState(false)
  const [queueUrl, setQueueUrl] = useState('')
  const [showDonationFooter, setShowDonationFooter] = useState(false)
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const [currentLyricIndex, setCurrentLyricIndex] = useState(0)
  const [cachedLyrics, setCachedLyrics] = useState(null)
  const [finishedTrackId, setFinishedTrackId] = useState(null)

  const nowPlayingRef = useRef(null)
  const lastFetchedAtRef = useRef(null)
  const progressTimerRef = useRef(null)
  const displayRightRef = useRef(null)

  const [qrSize, setQrSize] = useState(() => {
    try {
      const v = localStorage.getItem(QR_SIZE_KEY)
      return v ? Math.min(MAX_QR, Math.max(MIN_QR, parseInt(v, 10))) : 25
    } catch { return 25 }
  })
  const qrSizeRef = useRef(qrSize)
  qrSizeRef.current = qrSize

  const handleQrResizePointerDown = useCallback((e) => {
    if (!e.isPrimary) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    const pid = e.pointerId
    const startY = e.clientY
    const startSize = qrSizeRef.current

    const onMove = (ev) => {
      if (ev.pointerId !== pid) return
      if (ev.cancelable) ev.preventDefault()
      const container = displayRightRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      if (rect.height <= 0) return
      const delta = ((ev.clientY - startY) / rect.height) * 100
      const next = Math.min(MAX_QR, Math.max(MIN_QR, startSize + delta))
      setQrSize(next)
    }
    const onUp = (ev) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      try { localStorage.setItem(QR_SIZE_KEY, String(Math.round(qrSizeRef.current))) } catch {}
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])

  const appUrl = queueUrl || (typeof window !== 'undefined' ? `${window.location.origin}${queueHref()}` : '')

  const auraColor = useAuraColor(auraEnabled ? nowPlaying?.album_art : null)

  /** Extrapolated playback position (ms). Does not advance while paused. */
  function getPlaybackMs() {
    const track = nowPlayingRef.current
    if (!track) return 0
    const base = track.progress_ms ?? 0
    if (!track.is_playing) return base
    const fetchedAt = lastFetchedAtRef.current
    if (fetchedAt == null) return base
    return base + (Date.now() - fetchedAt)
  }

  // Poll now playing
  useEffect(() => {
    let cancelled = false
    let failCount = 0

    const fetchNowPlaying = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/now-playing', { timeout: 5000 })
        if (cancelled) return
        const track = res.data?.track ?? null

        if (track?.id && nowPlayingRef.current?.id && track.id !== nowPlayingRef.current.id) {
          setFinishedTrackId(nowPlayingRef.current.id)
        }

        if (track?.id !== nowPlayingRef.current?.id) {
          setCachedLyrics(null)
        }

        if (track && track.lyrics) {
          setCachedLyrics(track.lyrics)
          track.lyrics = track.lyrics
        } else if (track && cachedLyrics) {
          track.lyrics = cachedLyrics
        }

        setNowPlaying(track)
        nowPlayingRef.current = track
        lastFetchedAtRef.current = Date.now()
        setConnected(true)
        failCount = 0
        if (track?.progress_ms != null && track?.duration_ms) {
          setProgress((track.progress_ms / track.duration_ms) * 100)
        }
        setInitialized(true)
      } catch {
        failCount++
        if (failCount >= 3) setConnected(false)
        setInitialized(true)
      }
    }

    fetchNowPlaying()
    const interval = setInterval(fetchNowPlaying, POLL_NOW_PLAYING_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [cachedLyrics])

  // Progress bar + lyric line: tick every 100ms while playing (500ms was too coarse for sync)
  useEffect(() => {
    if (progressTimerRef.current) clearInterval(progressTimerRef.current)
    if (!nowPlayingRef.current?.is_playing) return

    const tick = () => {
      const track = nowPlayingRef.current
      const fetchedAt = lastFetchedAtRef.current
      if (!track?.duration_ms || !fetchedAt) return
      const currentMs = getPlaybackMs()
      const newProgress = Math.min((currentMs / track.duration_ms) * 100, 100)
      setProgress(newProgress)
      const lines = track.lyrics?.lines
      if (lines?.length) {
        setCurrentLyricIndex(computeLyricLineIndex(lines, currentMs + LYRIC_SYNC_OFFSET_MS))
      }
    }
    tick()
    progressTimerRef.current = setInterval(tick, 100)

    return () => clearInterval(progressTimerRef.current)
  }, [nowPlaying])

  // When paused (or lyrics arrive while paused), align lyric line without extrapolation
  useEffect(() => {
    const track = nowPlayingRef.current
    if (!track?.lyrics?.lines?.length) return
    if (track.is_playing) return
    const currentMs = track.progress_ms ?? 0
    setCurrentLyricIndex(computeLyricLineIndex(track.lyrics.lines, currentMs + LYRIC_SYNC_OFFSET_MS))
  }, [nowPlaying?.id, nowPlaying?.is_playing, nowPlaying?.lyrics])

  useEffect(() => {
    let cancelled = false

    const fetchQueue = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/queue/current', { timeout: 8000 })
        if (cancelled) return
        const queue = res.data?.queue?.slice(0, 20) ?? []
        setUpNext(queue)
      } catch {
        // keep showing last known queue
      }
    }

    fetchQueue()
    const interval = setInterval(fetchQueue, POLL_QUEUE_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  // Optimistic: remove first from queue when track changes
  useEffect(() => {
    if (finishedTrackId) {
      setUpNext((prev) => prev.slice(1))
    }
  }, [finishedTrackId])

  // Poll public config for voting_enabled and aura_enabled
  useEffect(() => {
    let cancelled = false

    const fetchConfig = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/config/public', { timeout: 5000 })
        if (cancelled) return
        setVotingEnabled(res.data?.voting_enabled ?? false)
        setAuraEnabled(res.data?.aura_enabled ?? false)
        setQueueUrl(res.data?.queue_url || '')
        const theme = res.data?.theme
        if (theme?.enabled && theme.colors) applyQueueTheme(theme.colors)
        else clearQueueTheme()
      } catch {
        if (!cancelled) setVotingEnabled(false)
      }
    }

    fetchConfig()
    const interval = setInterval(fetchConfig, 10000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  useEffect(() => {
    setShowDonationFooter(!isGuestDonationSeen())
  }, [])

  useEffect(() => {
    if (!votingEnabled) setVotes({})
  }, [votingEnabled])

  // Poll votes when voting enabled
  useEffect(() => {
    if (!votingEnabled) return
    let cancelled = false

    const fetchVotes = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/queue/votes', { timeout: 5000 })
        if (cancelled) return
        setVotes(res.data?.votes ?? {})
      } catch {
        // non-critical
      }
    }

    fetchVotes()
    const interval = setInterval(fetchVotes, POLL_VOTES_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [votingEnabled])

  return (
    <div className="product-shell fixed inset-0 flex h-dvh max-h-dvh select-none flex-col overflow-hidden">
      <a
        href={queueHref()}
        className="absolute left-3 top-2 z-40 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-foreground/10 bg-background/70 px-3 py-1.5 sm:top-3 sm:min-h-0 sm:px-2.5 text-xs font-medium text-muted-foreground backdrop-blur-sm transition-colors hover:border-foreground/20 hover:text-foreground"
        title="Back to queue"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        Queue
      </a>

      {!connected && (
        <div role="status" className="absolute left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-red-900/80 px-3.5 py-1.5 text-sm text-red-200 backdrop-blur">
          <WifiOff className="h-3.5 w-3.5" aria-hidden />
          Reconnecting…
        </div>
      )}

      <div data-display-panels className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div
          className="no-scrollbar flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain p-3 pt-14 transition-colors duration-300 sm:p-6 2xl:p-10"
          style={auraColor ? { background: `radial-gradient(ellipse at 50% 42%, rgba(${auraColor}, 0.28) 0%, rgba(${auraColor}, 0.08) 42%, transparent 72%)` } : {}}
        >
          <div className="mx-auto flex min-h-full w-full min-w-0 max-w-3xl flex-col items-center justify-center gap-3 py-2 sm:gap-4">
            {!initialized ? (
              <div className="flex flex-col items-center gap-3">
                <div className="h-[min(12rem,28vh)] w-[min(12rem,28vh)] animate-pulse rounded-3xl bg-foreground/5" />
                <div className="h-4 w-40 animate-pulse rounded-full bg-foreground/5" />
              </div>
            ) : !nowPlaying ? (
              <div className="flex flex-col items-center gap-4 text-muted-foreground">
                <div className="flex aspect-square h-[min(14rem,min(60vw,28vh))] w-[min(14rem,min(60vw,28vh))] items-center justify-center rounded-3xl bg-foreground/5">
                  <Music className="h-[min(3.5rem,9vmin)] w-[min(3.5rem,9vmin)]" aria-hidden />
                </div>
                <p className="text-[clamp(0.9375rem,1.5vw+0.5rem,1.125rem)]">Nothing playing</p>
              </div>
            ) : (
              <>
                <AlbumArt src={nowPlaying.album_art} alt={nowPlaying.album} size="lg" auraColor={auraColor} />
                <div className="flex w-full min-w-0 max-w-sm flex-col space-y-3 text-center">
                  <div className="min-w-0 shrink-0 px-0.5">
                    <h2
                      className="font-display line-clamp-3 break-words font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]"
                      style={{ fontSize: 'clamp(1rem, 1.75vw + 0.5rem, 1.625rem)' }}
                    >
                      {nowPlaying.name}
                    </h2>
                    <p
                      className="mt-1.5 line-clamp-3 break-words text-muted-foreground [overflow-wrap:anywhere]"
                      style={{ fontSize: 'clamp(0.8125rem, 0.9vw + 0.45rem, 1rem)' }}
                    >
                      {nowPlaying.artists}
                    </p>
                  </div>

                  <div className="w-full min-w-0 shrink-0 space-y-1.5">
                    <ProgressBar progress={progress} auraColor={auraColor} />
                    <div className="flex min-w-0 justify-between gap-2 font-mono text-xs text-muted-foreground">
                      <span className="min-w-0 truncate tabular-nums">{formatDuration(getPlaybackMs())}</span>
                      <span className="shrink-0 tabular-nums">{formatDuration(nowPlaying.duration_ms)}</span>
                    </div>
                  </div>

                  {nowPlaying.lyrics?.lines && (
                    <div className="flex max-h-[min(16rem,min(32vh,40dvh))] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-foreground/10 bg-foreground/[0.03] px-3 py-3">
                      <p className="mb-2 shrink-0 text-center text-xs font-medium text-muted-foreground">Lyrics</p>
                      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scroll-smooth rounded-xl px-0.5">
                        <div className="space-y-2 whitespace-normal break-words text-center [overflow-wrap:anywhere]">
                          {nowPlaying.lyrics.lines.map((line, idx) => (
                            <div
                              key={idx}
                              ref={idx === currentLyricIndex ? (el) => el?.scrollIntoView({ behavior: 'smooth', block: 'center' }) : null}
                            >
                              <p
                                className={`max-w-full leading-snug transition-colors duration-300 [overflow-wrap:anywhere] ${
                                  idx === currentLyricIndex
                                    ? 'text-[clamp(0.8125rem,0.85vw+0.5rem,0.9375rem)] font-semibold text-foreground'
                                    : idx < currentLyricIndex
                                      ? 'text-[clamp(0.75rem,0.65vw+0.45rem,0.8125rem)] text-muted-foreground/70'
                                      : 'text-[clamp(0.75rem,0.65vw+0.45rem,0.8125rem)] text-muted-foreground'
                                }`}
                              >
                                {line.words}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div
          ref={displayRightRef}
          data-display-right
          className="group/right relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden border-t border-foreground/10 p-3 sm:w-[42%] sm:flex-none sm:border-t-0 sm:p-4 md:p-5"
        >
          {appUrl && (
            <>
              <div
                className={cn(PILL, 'flex min-h-[88px] w-full shrink-0 items-center gap-3 overflow-hidden p-3 sm:gap-4 sm:p-4')}
                style={{ flex: `0 0 ${qrSize}%` }}
              >
                <QrCodeScaled value={appUrl} />
                <div className="flex min-w-0 flex-1 flex-col justify-center overflow-hidden [container-type:inline-size]">
                  <p
                    className="font-display font-semibold tracking-tight"
                    style={{ fontSize: 'clamp(0.875rem, 3.25cqi + 0.4rem, 1.5rem)' }}
                  >
                    Queue a song
                  </p>
                  <p
                    className="mt-1.5 break-all leading-snug text-muted-foreground"
                    style={{ fontSize: 'clamp(0.75rem, 3.5cqi + 0.4rem, 1.125rem)' }}
                  >
                    {appUrl}
                  </p>
                </div>
              </div>
              <div className="relative z-20 flex h-6 w-full shrink-0 items-center justify-center">
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize QR section"
                  className="absolute inset-0 z-10 cursor-row-resize touch-none"
                  onPointerDown={handleQrResizePointerDown}
                />
                <GripHorizontal aria-hidden className="pointer-events-none relative h-4 w-4 text-muted-foreground opacity-40 transition-opacity duration-150 group-hover/right:opacity-100" />
              </div>
            </>
          )}

          <div className={cn(PILL, 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-3 sm:p-4')}>
            <h2 className="mb-2 shrink-0 px-1 font-display text-sm font-semibold text-muted-foreground sm:mb-3">Up Next</h2>
            {upNext.length === 0 ? (
              <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
                Queue is empty
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scroll-pb-2 pr-1">
                <div className="w-full min-w-0 space-y-1 pt-0.5 sm:space-y-1.5">
                  {upNext.map((track, i) => {
                    const netVotes = votes[track.id] ?? 0
                    return (
                      <div
                        key={`${track.id}-${i}`}
                        className="flex items-center gap-2 rounded-2xl p-2 transition-colors hover:bg-foreground/5 sm:gap-3 sm:p-2.5"
                      >
                        <span className="w-5 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{i + 1}</span>
                        <AlbumArt src={track.album_art} alt={track.album} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 break-words text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                            {track.name}
                          </p>
                          <p className="mt-0.5 line-clamp-2 break-words text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                            {track.artists}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end justify-center gap-0.5">
                          {votingEnabled && track.votable && netVotes !== 0 && (
                            <div className={cn('flex items-center gap-1', netVotes > 0 ? 'text-primary' : 'text-red-500 dark:text-red-400')}>
                              {netVotes > 0 ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
                              <span className="text-xs font-semibold tabular-nums">{netVotes}</span>
                            </div>
                          )}
                          <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                            {formatDuration(track.duration_ms)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative flex shrink-0 items-center justify-between gap-4 border-t border-foreground/10 bg-background/95 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-8 sm:py-3.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <BrandMark size="sm" />
            <span className="font-display text-sm font-semibold tracking-tight">SpotiQueue</span>
          </div>
          {showDonationFooter && (
            <div className="flex min-w-0 items-center gap-2">
              <a
                href={SPONSOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  markGuestDonationSeen()
                  setShowDonationFooter(false)
                }}
              >
                Support this project
              </a>
              <button
                type="button"
                className="shrink-0 text-xs text-muted-foreground/80 hover:text-foreground"
                onClick={() => {
                  markGuestDonationSeen()
                  setShowDonationFooter(false)
                }}
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {nowPlaying?.is_playing ? (
            <div className="flex items-center gap-1.5 rounded-full bg-foreground/[0.06] px-2.5 py-1">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              <span className="text-xs text-muted-foreground">Live</span>
            </div>
          ) : (
            <span className="rounded-full bg-foreground/[0.04] px-2.5 py-1 text-xs text-muted-foreground">Paused</span>
          )}
          <button
            type="button"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground sm:h-9 sm:w-9"
            title={isDark ? 'Switch display to light' : 'Switch display to dark'}
            aria-label={isDark ? 'Switch display to light' : 'Switch display to dark'}
          >
            {isDark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  )
}
