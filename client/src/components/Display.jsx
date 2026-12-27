import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import axios, { getInstanceSlug, queueHref as buildQueueHref } from '@/lib/api'
import { SPONSOR_URL } from '@shared/donation.js'
import { isGuestDonationSeen, markGuestDonationSeen } from '@shared/donationGuest.js'
import { usePredictedPlayback } from '../hooks/usePredictedPlayback'
import {
  POLL_NOW_PLAYING_LATCH_MS,
  POLL_NOW_PLAYING_MS,
  POLL_QUEUE_MS,
  POLL_VOTES_MS
} from '@/lib/pollIntervals'
import {
  shouldAcceptNowPlayingPoll,
  applyPlaybackPoll,
  getExtrapolatedProgressMs
} from '@/lib/playbackPrediction'
import { QRCodeSVG } from 'qrcode.react'
import { Music, ChevronUp, ChevronDown, WifiOff, GripHorizontal, GripVertical, ArrowLeft, X, Sun, Moon } from 'lucide-react'
import { useAuraColor } from '../hooks/useAuraColor'
import { cn } from '@/lib/utils'
import BrandMark from './BrandMark'
import usePageTitle from '../lib/usePageTitle'
import { applyDisplayTheme } from '../lib/queueTheme'
import {
  buildTimeUntilByQueueItem,
  computeTotalQueueWaitMs,
  formatCountdownMs
} from '@/lib/queueTimeEstimate'
import { useTheme } from './theme-provider'

import {
  MIN_PILL,
  MAX_PILL,
  MIN_QUEUE_COL,
  MAX_QUEUE_COL,
  maxQrPlatePx,
  maxQrSizeVh,
  loadPillsLayout,
  savePillsLayout,
  loadColumnsLayout,
  saveColumnsLayout,
  clampLyricsDelaySeconds,
  computeLyricLineIndex,
  formatDuration,
  absoluteQueueUrl
} from '@/lib/displayLayout'

const POLL_CONFIG_MS = 15000

const LYRICS_PANEL_MS = 480

function prefersReducedMotion() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Expand/collapse lyrics: slides out from under the art, then folds away on hide. */
function AnimatedLyricsPanel({ lines, currentIndex }) {
  const activeLyricRef = useRef(null)
  const lyricsScrollRef = useRef(null)
  const hasLines = Array.isArray(lines) && lines.length > 0
  const [mounted, setMounted] = useState(hasLines)
  const [open, setOpen] = useState(false)
  const [displayLines, setDisplayLines] = useState(() => (hasLines ? lines : []))
  const closeTimerRef = useRef(null)

  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }

    if (hasLines) {
      setDisplayLines(lines)
      setMounted(true)
      return undefined
    }

    if (!mounted) return undefined

    if (prefersReducedMotion()) {
      setOpen(false)
      setMounted(false)
      setDisplayLines([])
      return undefined
    }

    setOpen(false)
    closeTimerRef.current = setTimeout(() => {
      setMounted(false)
      setDisplayLines([])
      closeTimerRef.current = null
    }, LYRICS_PANEL_MS)

    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [hasLines, lines, mounted])

  useEffect(() => {
    if (!mounted || !hasLines) return undefined
    if (prefersReducedMotion()) {
      setOpen(true)
      return undefined
    }
    let cancelled = false
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!cancelled) setOpen(true)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(id)
    }
  }, [mounted, hasLines])

  // Keep the active line centered inside the lyrics list without moving the page.
  useEffect(() => {
    const box = lyricsScrollRef.current
    if (!mounted || !box) return
    const line = activeLyricRef.current
    if (currentIndex < 0 || !line) {
      box.scrollTop = 0
      return
    }
    const top = line.offsetTop - (box.clientHeight - line.offsetHeight) / 2
    box.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [mounted, open, currentIndex, displayLines])

  if (!mounted || !displayLines.length) return null

  return (
    <div
      className={cn(
        'grid min-w-0 w-full transition-[grid-template-rows] ease-out',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}
      style={{ transitionDuration: `${LYRICS_PANEL_MS}ms` }}
      aria-hidden={!open}
    >
      <div className="min-h-0 overflow-hidden">
        <div
          className={cn(
            'mt-2 flex max-h-[min(16rem,min(32vh,40dvh))] min-h-[5rem] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 transition-[opacity,transform] ease-out',
            open ? 'translate-y-0 opacity-100' : '-translate-y-5 opacity-0'
          )}
          style={{
            transitionDuration: `${LYRICS_PANEL_MS}ms`,
            transformOrigin: 'top center'
          }}
        >
          <p className="mb-2 shrink-0 text-center text-xs font-semibold text-white/40">
            Lyrics
          </p>
          <div
            ref={lyricsScrollRef}
            className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl px-0.5"
          >
            <div className="space-y-2 whitespace-normal break-words text-center [overflow-wrap:anywhere]">
              {displayLines.map((line, idx) => (
                <div
                  key={idx}
                  ref={idx === currentIndex ? activeLyricRef : null}
                >
                  <p
                    className={`max-w-full leading-snug transition-all duration-300 [overflow-wrap:anywhere] ${
                      idx === currentIndex
                        ? 'text-[clamp(0.8125rem,0.85vw+0.5rem,0.9375rem)] font-semibold text-white'
                        : idx < currentIndex
                          ? 'text-[clamp(0.75rem,0.65vw+0.45rem,0.8125rem)] text-white/40'
                          : 'text-[clamp(0.75rem,0.65vw+0.45rem,0.8125rem)] text-white/60'
                    }`}
                  >
                    {line.words}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function DisplayHelpDialog({ open, onClose }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <button
        type="button"
        aria-label="Close help"
        className="absolute inset-0 bg-black/45"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="display-help-title"
        className="relative z-10 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-white/15 bg-ink/95 p-4 shadow-2xl shadow-black/50 backdrop-blur-md sm:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="display-help-title" className="font-display text-base font-semibold tracking-tight">
            Bigscreen tips
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 text-sm leading-relaxed text-white/70">
          <p>
            This is the room TV view. Now playing sits on one side, with the join QR and up next on the other.
            Guests still add songs from the phone queue page.
          </p>
          <p>
            <span className="font-medium text-white/90">Move the queue column.</span>{' '}
            Grab the vertical grip between the panels and drag to widen or shrink the queue.
            Double-click that grip to flip the queue to the other side.
          </p>
          <p>
            <span className="font-medium text-white/90">Reorder QR and Up Next.</span>{' '}
            Grab the horizontal grip between those pills and drag to resize the QR block.
            Double-click that grip to swap which one sits on top.
          </p>
          <p className="text-xs text-white/45">
            Layout choices stay on this browser. Use Queue in the top corner to leave bigscreen.
          </p>
        </div>
      </div>
    </div>
  )
}

function ProgressBar({ progress, auraColor, immersive, isLight }) {
  const brandColor = '29, 185, 84'
  const effectiveColor = auraColor || (immersive ? brandColor : null)
  const trackClass = immersive ? 'bg-transparent' : isLight ? 'bg-black/20' : 'bg-white/15'
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full', trackClass)}>
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(Math.max(progress, 0), 100)}%`,
          backgroundColor: effectiveColor ? `rgb(${effectiveColor})` : '#1DB954',
          transition: 'width 500ms'
        }}
      />
    </div>
  )
}

function QrCodeScaled({ value, sizeVh }) {
  const hostRef = useRef(null)
  const [platePx, setPlatePx] = useState(96)

  useEffect(() => {
    const host = hostRef.current
    const pill = host?.parentElement
    if (!host || !pill) return

    const update = () => {
      const byVh = Math.round((Math.max(MIN_PILL, sizeVh) / 100) * window.innerHeight)
      const byWidth = maxQrPlatePx(pill.clientWidth)
      const byAbs = Math.round((MAX_PILL / 100) * window.innerHeight)
      const plate = Math.max(56, Math.min(byVh, byWidth, byAbs))
      setPlatePx(plate)
    }

    update()
    const ro = new ResizeObserver(update)
    ro.observe(pill)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [sizeVh])

  const qrPx = Math.max(40, platePx - 16)
  return (
    <div
      ref={hostRef}
      className="shrink-0 rounded-2xl bg-white p-2 shadow-lg shadow-black/20"
      style={{ width: platePx, height: platePx }}
    >
      <QRCodeSVG value={value} size={qrPx} />
    </div>
  )
}

function AlbumArt({ src, alt, size = 'lg', auraColor, immersive = false }) {
  const [error, setError] = useState(false)
  /* Bigscreen: scale with viewport (vmin/vh) so 1080p TVs stay compact; cap max on large screens */
  const sizeClass = size === 'lg'
    ? 'max-w-full w-[min(18rem,min(70vw,32vh))] h-[min(18rem,min(70vw,32vh))] max-h-[min(36vh,18rem)] aspect-square'
    : 'h-10 w-10 sm:h-12 sm:w-12'
  const radiusClass = size === 'lg' ? 'rounded-3xl' : 'rounded-xl'
  const iconSize = size === 'lg' ? 'h-[min(3.5rem,9vmin)] w-[min(3.5rem,9vmin)]' : 'h-5 w-5'

  if (!src || error) {
    return (
      <div className={`${sizeClass} ${radiusClass} flex flex-shrink-0 items-center justify-center bg-white/10`}>
        <Music className={`${iconSize} text-white/40`} />
      </div>
    )
  }

  const brandColor = '29, 185, 84'

  const effectiveColor = auraColor || (immersive ? brandColor : null)

  return (
    // Padding keeps the halo inside this box so ancestor overflow does not chop hard edges
    <div className={`relative flex-shrink-0 ${immersive && effectiveColor ? 'p-4 sm:p-8 md:p-12' : ''}`}>
      {immersive && effectiveColor && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div
            className="h-[70%] w-[70%] rounded-full opacity-90"
            style={{
              background: `radial-gradient(circle, rgba(${effectiveColor}, 0.55) 0%, rgba(${effectiveColor}, 0.22) 40%, transparent 70%)`,
              filter: 'blur(28px)'
            }}
          />
        </div>
      )}
      <img
        src={src}
        alt={alt || 'Album art'}
        className={`relative z-[1] ${sizeClass} ${radiusClass} object-cover shadow-2xl`}
        style={
          immersive && effectiveColor
            ? {
                boxShadow: `
                  0 0 24px rgba(${effectiveColor}, 0.45),
                  0 0 56px rgba(${effectiveColor}, 0.3),
                  0 0 96px rgba(${effectiveColor}, 0.18)
                `
              }
            : undefined
        }
        onError={() => setError(true)}
      />
    </div>
  )
}

export default function Display() {
  const slug = getInstanceSlug()
  const queueHref = buildQueueHref()
  const { resolvedTheme, setTheme } = useTheme()
  const displayMode = resolvedTheme === 'light' ? 'light' : 'dark'
  const displayThemeColorsRef = useRef(null)

  const [nowPlaying, setNowPlaying] = useState(null)
  const [nowPlayingFetchedAt, setNowPlayingFetchedAt] = useState(null)
  const [upNext, setUpNext] = useState([])
  const [votes, setVotes] = useState({})
  const [connected, setConnected] = useState(true)
  const [progress, setProgress] = useState(0)
  const [initialized, setInitialized] = useState(false)
  const [votingEnabled, setVotingEnabled] = useState(false)
  const [showQueueLengthEstimate, setShowQueueLengthEstimate] = useState(false)
  const [showSongTimeUntil, setShowSongTimeUntil] = useState(false)
  const [estimateTick, setEstimateTick] = useState(0)
  const [auraEnabled, setAuraEnabled] = useState(false)
  const [lyricsDelaySeconds, setLyricsDelaySeconds] = useState(0)
  const [queueUrl, setQueueUrl] = useState('')
  const [instanceName, setInstanceName] = useState('')
  const [showDonationFooter, setShowDonationFooter] = useState(() => !isGuestDonationSeen())
  const [helpOpen, setHelpOpen] = useState(false)
  const [currentLyricIndex, setCurrentLyricIndex] = useState(-1)
  const [cachedLyrics, setCachedLyrics] = useState(null)
  const [cachedLyricsTrackId, setCachedLyricsTrackId] = useState(null)
  const [finishedTrackId, setFinishedTrackId] = useState(null)
  const [isNarrowScreen, setIsNarrowScreen] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  )

  usePageTitle(`Bigscreen - ${instanceName || slug || 'Queue'}`)

  useEffect(() => {
    applyDisplayTheme(null)
  }, [])

  useEffect(() => {
    applyDisplayTheme(displayThemeColorsRef.current)
  }, [displayMode])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = () => setIsNarrowScreen(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const nowPlayingRef = useRef(null)
  const nowPlayingPollSeqRef = useRef(0)
  const playbackAnchorRef = useRef(null)
  const predictionLatchRef = useRef(null)
  const progressTimerRef = useRef(null)
  const displayPanelsRef = useRef(null)
  const displayRightRef = useRef(null)
  const lyricsDelaySecondsRef = useRef(0)

  const [pillsLayout, setPillsLayout] = useState(loadPillsLayout)
  const pillsLayoutRef = useRef(pillsLayout)
  pillsLayoutRef.current = pillsLayout

  const [columnsLayout, setColumnsLayout] = useState(loadColumnsLayout)
  const columnsLayoutRef = useRef(columnsLayout)
  columnsLayoutRef.current = columnsLayout

  const [isWideLayout, setIsWideLayout] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : true
  )
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)')
    const onChange = () => setIsWideLayout(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const updatePillsLayout = useCallback((patch) => {
    setPillsLayout((prev) => {
      const next = { ...prev, ...patch }
      pillsLayoutRef.current = next
      savePillsLayout(next)
      return next
    })
  }, [])

  const updateColumnsLayout = useCallback((patch) => {
    setColumnsLayout((prev) => {
      const next = { ...prev, ...patch }
      columnsLayoutRef.current = next
      saveColumnsLayout(next)
      return next
    })
  }, [])

  const handlePillResizePointerDown = useCallback((e) => {
    if (!e.isPrimary) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    const pid = e.pointerId
    const startY = e.clientY
    const startSize = pillsLayoutRef.current.size
    const primary = pillsLayoutRef.current.primary
    const rightEl = displayRightRef.current
    if (rightEl) rightEl.dataset.resizing = '1'

    const onMove = (ev) => {
      if (ev.pointerId !== pid) return
      if (ev.cancelable) ev.preventDefault()
      // Dragging the handle away from the QR pill grows the QR (and the hugging box)
      const sign = primary === 'qr' ? 1 : -1
      const delta = (sign * (ev.clientY - startY) / window.innerHeight) * 100
      const pillW = displayRightRef.current?.clientWidth ?? 0
      const maxVh = maxQrSizeVh(pillW)
      const next = Math.min(maxVh, Math.max(MIN_PILL, startSize + delta))
      setPillsLayout((prev) => {
        const updated = { ...prev, size: next }
        pillsLayoutRef.current = updated
        return updated
      })
    }
    const onUp = (ev) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (rightEl) delete rightEl.dataset.resizing
      savePillsLayout(pillsLayoutRef.current)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])

  const handlePillSeparatorDblClick = useCallback((e) => {
    e.preventDefault()
    updatePillsLayout({
      primary: pillsLayoutRef.current.primary === 'qr' ? 'queue' : 'qr'
    })
  }, [updatePillsLayout])

  const handleColumnResizePointerDown = useCallback((e) => {
    if (!e.isPrimary) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const pid = e.pointerId
    const startX = e.clientX
    const startWidth = columnsLayoutRef.current.queueWidth
    const queueSide = columnsLayoutRef.current.queueSide
    const rightEl = displayRightRef.current
    if (rightEl) rightEl.dataset.colResizing = '1'

    const onMove = (ev) => {
      if (ev.pointerId !== pid) return
      if (ev.cancelable) ev.preventDefault()
      const container = displayPanelsRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      // Peel queue column: drag toward album shrinks queue (more art space)
      const delta =
        queueSide === 'right'
          ? ((startX - ev.clientX) / rect.width) * 100
          : ((ev.clientX - startX) / rect.width) * 100
      const next = Math.min(MAX_QUEUE_COL, Math.max(MIN_QUEUE_COL, startWidth + delta))
      setColumnsLayout((prev) => {
        const updated = { ...prev, queueWidth: next }
        columnsLayoutRef.current = updated
        return updated
      })
    }
    const onUp = (ev) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (rightEl) delete rightEl.dataset.colResizing
      saveColumnsLayout(columnsLayoutRef.current)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])

  const handleColumnSeparatorDblClick = useCallback((e) => {
    e.preventDefault()
    e.stopPropagation()
    updateColumnsLayout({
      queueSide: columnsLayoutRef.current.queueSide === 'right' ? 'left' : 'right'
    })
  }, [updateColumnsLayout])

  const appUrl = absoluteQueueUrl(queueUrl, queueHref)

  const { displayTrack, displayQueue, displayFetchedAt, isLatched, predictionLatch } = usePredictedPlayback(
    nowPlaying,
    nowPlayingFetchedAt,
    upNext,
    250
  )
  predictionLatchRef.current = predictionLatch

  const displayTrackWithLyrics = useMemo(() => {
    if (!displayTrack) return null
    if (displayTrack._predicted) return displayTrack
    const cachedForTrack =
      cachedLyricsTrackId === displayTrack.id ? cachedLyrics : null
    const lyrics = displayTrack.lyrics || cachedForTrack
    return lyrics ? { ...displayTrack, lyrics } : displayTrack
  }, [displayTrack, cachedLyrics, cachedLyricsTrackId])

  const auraColor = useAuraColor(auraEnabled ? displayTrackWithLyrics?.album_art : null)

  /** Extrapolated playback position (ms). Does not advance while paused. */
  function getPlaybackMs(track = displayTrackWithLyrics) {
    if (!track) return 0
    const anchor = track._predicted
      ? { clientReceivedAt: displayFetchedAt, baseProgressMs: 0 }
      : playbackAnchorRef.current
    return getExtrapolatedProgressMs(track, anchor)
  }

  // Poll now playing
  useEffect(() => {
    let cancelled = false
    let failCount = 0

    const fetchNowPlaying = async () => {
      if (cancelled) return
      const pollSeq = ++nowPlayingPollSeqRef.current
      try {
        const res = await axios.get('/api/now-playing', { timeout: 8000 })
        if (cancelled || pollSeq !== nowPlayingPollSeqRef.current) return
        const track = res.data?.track ?? null
        const serverTime = res.data?.server_time ?? null
        const { accept } = shouldAcceptNowPlayingPoll(track, predictionLatchRef.current)
        if (!accept) return

        const prev = nowPlayingRef.current
        if (track?.id && track.id !== prev?.id) {
          setFinishedTrackId(track.id)
        }

        if (track?.id !== prev?.id) {
          setCachedLyrics(null)
          setCachedLyricsTrackId(null)
          setCurrentLyricIndex(-1)
        }

        if (track?.lyrics && track?.id) {
          setCachedLyrics(track.lyrics)
          setCachedLyricsTrackId(track.id)
        }

        const clientReceivedAt = Date.now()
        const { anchor, updated } = applyPlaybackPoll(
          prev,
          track,
          playbackAnchorRef.current,
          serverTime,
          clientReceivedAt
        )
        playbackAnchorRef.current = anchor
        setNowPlaying(track)
        nowPlayingRef.current = track
        if (updated) {
          setNowPlayingFetchedAt(clientReceivedAt)
          if (track?.duration_ms) {
            const currentMs = getExtrapolatedProgressMs(track, playbackAnchorRef.current)
            setProgress(Math.min((currentMs / track.duration_ms) * 100, 100))
          }
        }
        setConnected(true)
        failCount = 0
        setInitialized(true)
      } catch {
        failCount++
        if (failCount >= 5) setConnected(false)
        setInitialized(true)
      }
    }

    fetchNowPlaying()
    const interval = setInterval(fetchNowPlaying, POLL_NOW_PLAYING_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  useEffect(() => {
    if (!isLatched) return undefined
    let cancelled = false

    const fetchNowPlaying = async () => {
      if (cancelled) return
      const pollSeq = ++nowPlayingPollSeqRef.current
      try {
        const res = await axios.get('/api/now-playing', { timeout: 8000 })
        if (cancelled || pollSeq !== nowPlayingPollSeqRef.current) return
        const track = res.data?.track ?? null
        const serverTime = res.data?.server_time ?? null
        const { accept } = shouldAcceptNowPlayingPoll(track, predictionLatchRef.current)
        if (!accept) return
        const prev = nowPlayingRef.current
        if (track?.id !== prev?.id) {
          setCachedLyrics(null)
          setCachedLyricsTrackId(null)
          setCurrentLyricIndex(-1)
        }
        if (track?.lyrics && track?.id) {
          setCachedLyrics(track.lyrics)
          setCachedLyricsTrackId(track.id)
        }
        const clientReceivedAt = Date.now()
        const { anchor, updated } = applyPlaybackPoll(
          prev,
          track,
          playbackAnchorRef.current,
          serverTime,
          clientReceivedAt
        )
        playbackAnchorRef.current = anchor
        setNowPlaying(track)
        nowPlayingRef.current = track
        if (updated) {
          setNowPlayingFetchedAt(clientReceivedAt)
          if (track?.duration_ms) {
            const currentMs = getExtrapolatedProgressMs(track, playbackAnchorRef.current)
            setProgress(Math.min((currentMs / track.duration_ms) * 100, 100))
          }
        }
      } catch {
        /* keep last known */
      }
    }

    fetchNowPlaying()
    const interval = setInterval(fetchNowPlaying, POLL_NOW_PLAYING_LATCH_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [isLatched])

  // Progress bar + lyric line: tick every 100ms while playing
  useEffect(() => {
    if (progressTimerRef.current) clearInterval(progressTimerRef.current)
    if (!displayTrackWithLyrics?.is_playing) return

    const tick = () => {
      const track = displayTrackWithLyrics
      if (!track?.duration_ms) return
      const currentMs = getPlaybackMs(track)
      const newProgress = Math.min((currentMs / track.duration_ms) * 100, 100)
      setProgress(newProgress)
      const lines = track.lyrics?.lines
      if (lines?.length) {
        const delayMs = lyricsDelaySecondsRef.current * 1000
        setCurrentLyricIndex(computeLyricLineIndex(lines, currentMs + delayMs))
      }
    }
    tick()
    progressTimerRef.current = setInterval(tick, 100)

    return () => clearInterval(progressTimerRef.current)
  }, [displayTrackWithLyrics, displayFetchedAt, lyricsDelaySeconds])

  // When paused (or lyrics arrive while paused), align lyric line without extrapolation
  useEffect(() => {
    const track = displayTrackWithLyrics
    if (!track?.lyrics?.lines?.length) return
    if (track.is_playing) return
    const currentMs = track.progress_ms ?? 0
    const delayMs = lyricsDelaySeconds * 1000
    setCurrentLyricIndex(computeLyricLineIndex(track.lyrics.lines, currentMs + delayMs))
  }, [displayTrackWithLyrics?.id, displayTrackWithLyrics?.is_playing, displayTrackWithLyrics?.lyrics, lyricsDelaySeconds])

  useEffect(() => {
    let cancelled = false

    const fetchQueue = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/queue/current', { timeout: 8000 })
        if (cancelled) return
        const playingId = nowPlayingRef.current?.id
        const queue = (res.data?.queue ?? [])
          .filter((track) => track?.id && track.id !== playingId)
        setUpNext(queue)
      } catch {
        // keep showing last known queue
      }
    }

    fetchQueue()
    const interval = setInterval(fetchQueue, POLL_QUEUE_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  // Optimistic: drop the track that just became now-playing (queue cache can lag)
  useEffect(() => {
    if (finishedTrackId) {
      setUpNext((prev) => prev.filter((track) => track?.id !== finishedTrackId))
    }
  }, [finishedTrackId])

  // Poll public config for voting_enabled, aura_enabled, lyrics delay
  useEffect(() => {
    let cancelled = false

    const fetchConfig = async () => {
      if (cancelled) return
      try {
        const res = await axios.get('/api/config/public', { timeout: 5000 })
        if (cancelled) return
        setVotingEnabled(res.data?.voting_enabled ?? false)
        setShowQueueLengthEstimate(res.data?.bigscreen_show_queue_length_estimate === true)
        setShowSongTimeUntil(res.data?.bigscreen_show_song_time_until === true)
        setAuraEnabled(res.data?.aura_enabled ?? false)
        const delay = clampLyricsDelaySeconds(res.data?.lyrics_delay_seconds)
        lyricsDelaySecondsRef.current = delay
        setLyricsDelaySeconds(delay)
        setQueueUrl(res.data?.queue_url || '')
        const name = (res.data?.instance_name || '').trim()
        setInstanceName(name || slug || '')
        const theme = res.data?.theme
        const themeColors = theme?.enabled && theme.colors ? theme.colors : null
        displayThemeColorsRef.current = themeColors
        applyDisplayTheme(themeColors)
      } catch {
        if (!cancelled) setVotingEnabled(false)
      }
    }

    fetchConfig()
    const interval = setInterval(fetchConfig, POLL_CONFIG_MS)
    return () => { cancelled = true; clearInterval(interval) }
  }, [slug])

  useEffect(() => {
    if (!votingEnabled) setVotes({})
  }, [votingEnabled])

  useEffect(() => {
    if (!showQueueLengthEstimate && !showSongTimeUntil) return undefined
    const id = setInterval(() => setEstimateTick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [showQueueLengthEstimate, showSongTimeUntil])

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

  const primaryIsQr = pillsLayout.primary === 'qr'
  const hasQr = Boolean(appUrl)
  const queueOnLeft = columnsLayout.queueSide === 'left'
  const gripReveal =
    'opacity-0 transition-opacity duration-150 group-hover/right:opacity-100 group-data-[resizing]/right:opacity-100 group-data-[col-resizing]/right:opacity-100 [@media(hover:none)]:opacity-40'

  const nowPlayingPanel = (
    <div
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain p-3 no-scrollbar transition-colors duration-300 sm:p-6 2xl:p-10"
      style={auraColor ? { background: `radial-gradient(ellipse at 50% 42%, rgba(${auraColor}, 0.28) 0%, rgba(${auraColor}, 0.08) 42%, transparent 72%)` } : {}}
    >
      <div className="mx-auto flex min-h-full w-full min-w-0 max-w-3xl flex-col items-center justify-center gap-3 py-2 sm:gap-4">
        {!initialized ? (
          <div className="flex flex-col items-center gap-3 text-white/40">
            <div className="h-[min(12rem,28vh)] w-[min(12rem,28vh)] animate-pulse rounded-3xl bg-white/5" />
            <div className="h-4 w-40 animate-pulse rounded-full bg-white/5" />
          </div>
        ) : !displayTrackWithLyrics ? (
          <div className="flex flex-col items-center gap-4 text-white/40">
            <div className="flex aspect-square h-[min(14rem,min(60vw,28vh))] w-[min(14rem,min(60vw,28vh))] items-center justify-center rounded-3xl bg-white/5">
              <Music className="h-[min(3.5rem,9vmin)] w-[min(3.5rem,9vmin)]" />
            </div>
            <p className="text-[clamp(0.9375rem,1.5vw+0.5rem,1.125rem)]">Nothing playing</p>
          </div>
        ) : (
          <>
            <AlbumArt
              src={displayTrackWithLyrics.album_art}
              alt={displayTrackWithLyrics.album}
              size="lg"
              auraColor={auraColor}
              immersive={auraEnabled}
            />
            <div className="flex w-full min-w-0 max-w-sm flex-col space-y-3 text-center">
              <div className="min-w-0 shrink-0 px-0.5">
                <h2
                  className="font-display line-clamp-3 break-words font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]"
                  style={{ fontSize: 'clamp(1rem, 1.75vw + 0.5rem, 1.625rem)' }}
                >
                  {displayTrackWithLyrics.name}
                </h2>
                <p
                  className="mt-1.5 line-clamp-3 break-words text-white/55 [overflow-wrap:anywhere]"
                  style={{ fontSize: 'clamp(0.8125rem, 0.9vw + 0.45rem, 1rem)' }}
                >
                  {displayTrackWithLyrics.artists}
                </p>
              </div>
              <div className="w-full min-w-0 shrink-0 space-y-1.5">
                <ProgressBar
                  progress={progress}
                  auraColor={auraColor}
                  immersive={auraEnabled}
                  isLight={displayMode === 'light'}
                />
                <div className="flex min-w-0 justify-between gap-2 font-mono text-xs text-white/40">
                  <span className="min-w-0 truncate tabular-nums">{formatDuration(getPlaybackMs(displayTrackWithLyrics))}</span>
                  <span className="shrink-0 tabular-nums">{formatDuration(displayTrackWithLyrics.duration_ms)}</span>
                </div>
              </div>
              <AnimatedLyricsPanel
                lines={displayTrackWithLyrics.lyrics?.lines}
                currentIndex={currentLyricIndex}
              />
            </div>
          </>
        )}
      </div>
    </div>
  )

  const qrPill = hasQr ? (
    <div className="display-pill flex w-full shrink-0 items-center gap-3 overflow-hidden rounded-3xl border px-3 py-3 sm:gap-4 sm:px-4 sm:py-3.5">
      <QrCodeScaled value={appUrl} sizeVh={pillsLayout.size} />
      <div className="@container min-w-[9rem] flex-1 flex flex-col justify-center overflow-hidden">
        <p
          className="font-display font-semibold tracking-tight"
          style={{ fontSize: 'clamp(0.875rem, 3.25cqi + 0.4rem, 1.5rem)' }}
        >
          Queue a song
        </p>
        <p
          className="mt-1.5 break-all leading-snug text-white/40"
          style={{ fontSize: 'clamp(0.75rem, 3.5cqi + 0.4rem, 1.125rem)' }}
        >
          {appUrl}
        </p>
      </div>
    </div>
  ) : null

  const visibleUpNext = displayTrackWithLyrics?.id
    ? displayQueue.filter((track) => track?.id !== displayTrackWithLyrics.id)
    : displayQueue

  void estimateTick

  const queueTimeUntilByItem = useMemo(
    () =>
      showSongTimeUntil
        ? buildTimeUntilByQueueItem(displayQueue, displayTrackWithLyrics, playbackAnchorRef.current)
        : new Map(),
    [showSongTimeUntil, displayQueue, displayTrackWithLyrics, estimateTick]
  )

  const totalBigscreenQueueWaitMs = useMemo(
    () =>
      showQueueLengthEstimate
        ? computeTotalQueueWaitMs(displayQueue, displayTrackWithLyrics, playbackAnchorRef.current)
        : 0,
    [showQueueLengthEstimate, displayQueue, displayTrackWithLyrics, estimateTick]
  )

  const queuePill = (
    <div className="display-pill flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-3xl border px-3 py-3 sm:px-4 sm:py-4">
      <div className="mb-2 shrink-0 sm:mb-3">
        <p className="text-xs font-semibold text-white/40">Up Next</p>
        {showQueueLengthEstimate && totalBigscreenQueueWaitMs > 0 && (
          <p className="mt-1 text-[11px] tabular-nums text-white/35" role="status">
            About {formatCountdownMs(totalBigscreenQueueWaitMs)} of SpotiQueue songs
          </p>
        )}
      </div>
      {visibleUpNext.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-white/30">
          Queue is empty
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scroll-pb-2 pr-1">
          <div className="w-full min-w-0 space-y-1 pt-0.5 sm:space-y-1.5">
            {visibleUpNext.map((track, i) => {
              const netVotes = track.queue_item_id != null ? votes[track.queue_item_id] ?? 0 : 0
              return (
                <div
                  key={track.queue_item_id ?? `${track.id}-${i}`}
                  className="flex items-start gap-2 rounded-2xl p-2 transition-colors hover:bg-white/[0.05] sm:gap-3 sm:p-2.5"
                >
                  <span className="w-5 shrink-0 pt-1 text-right text-sm tabular-nums text-white/30">{track.position ?? i + 1}</span>
                  <AlbumArt src={track.album_art} alt={track.album} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 break-words text-sm font-medium leading-snug [overflow-wrap:anywhere]">
                      {track.name}
                      {track.starting_soon && (
                        <span className="ml-1.5 rounded-full bg-brand/15 px-1.5 py-0.5 text-[11px] font-semibold text-brand align-middle">
                          Starting soon
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 line-clamp-2 break-words text-xs leading-snug text-white/50 [overflow-wrap:anywhere]">
                      {track.artists}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end justify-center gap-0.5">
                    {votingEnabled && track.votable && netVotes !== 0 && (
                      <div
                        className={cn(
                          'flex items-center gap-1',
                          netVotes > 0 ? 'text-brand' : 'text-red-400'
                        )}
                      >
                        {netVotes > 0 ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span className="text-xs font-semibold tabular-nums">{netVotes}</span>
                      </div>
                    )}
                    <span className="whitespace-nowrap font-mono text-xs tabular-nums text-white/30">
                      {showSongTimeUntil &&
                      track.queue_item_id &&
                      queueTimeUntilByItem.has(String(track.queue_item_id))
                        ? formatCountdownMs(queueTimeUntilByItem.get(String(track.queue_item_id)), {
                            leadingMinus: true
                          })
                        : formatDuration(track.duration_ms)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )

  const queueColumn = (
    <div
      ref={displayRightRef}
      data-display-right
      className="group/right relative flex min-h-0 min-w-0 flex-col overflow-hidden border-t border-white/10 p-3 sm:border-t-0 sm:p-4 md:p-5"
      style={
        isWideLayout
          ? { flex: `0 0 ${columnsLayout.queueWidth}%`, width: `${columnsLayout.queueWidth}%`, maxWidth: '58%', minWidth: '22%' }
          : { flex: '1 1 auto', width: '100%' }
      }
    >
      <div
        className={cn(
          'absolute inset-y-0 z-30 hidden w-6 items-center justify-center sm:flex',
          queueOnLeft ? '-right-3' : '-left-3',
          gripReveal
        )}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize queue column. Double-click to move queue to the other side."
          title="Drag to resize · Double-click: move queue left/right"
          className="absolute inset-0 z-10 cursor-col-resize touch-none"
          onPointerDown={handleColumnResizePointerDown}
          onDoubleClick={handleColumnSeparatorDblClick}
        />
        <GripVertical className="pointer-events-none relative z-0 h-4 w-4 text-white/40" />
      </div>

      {hasQr ? (
        <>
          {primaryIsQr ? qrPill : queuePill}
          <div className="relative z-20 flex h-6 w-full shrink-0 items-center justify-center">
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize pills. Double-click to swap order."
              title="Drag to resize QR · Double-click: swap QR / Up Next"
              className="absolute inset-0 z-10 cursor-row-resize touch-none"
              onPointerDown={handlePillResizePointerDown}
              onDoubleClick={handlePillSeparatorDblClick}
            />
            <GripHorizontal className={cn('pointer-events-none relative z-0 h-4 w-4 text-white/40', gripReveal)} />
          </div>
          {primaryIsQr ? queuePill : qrPill}
        </>
      ) : (
        queuePill
      )}
    </div>
  )

  return (
    <div className="fixed inset-0 flex h-[100dvh] max-h-[100dvh] select-none flex-col overflow-hidden bg-ink text-white">
      {isNarrowScreen ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <Music className="h-8 w-8 text-brand" />
          <h1 className="font-display text-2xl font-semibold tracking-tight">Bigscreen is for larger screens</h1>
          <p className="max-w-sm text-sm text-white/60">
            Use a TV, laptop, or tablet in landscape for the party display. On phones, the guest queue works better.
          </p>
          <a
            href={queueHref}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to queue
          </a>
        </div>
      ) : (
        <>
      <a
        href={queueHref}
        className={`${queueOnLeft ? 'right-3' : 'left-3'} absolute top-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs font-medium text-white/70 backdrop-blur-sm transition-colors hover:border-white/20 hover:bg-black/55 hover:text-white`}
        title="Back to queue"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Queue
      </a>

      <DisplayHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      {!connected && (
        <div className="absolute left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-red-900/80 px-3.5 py-1.5 text-sm text-red-200 backdrop-blur">
          <WifiOff className="h-3.5 w-3.5" />
          Reconnecting…
        </div>
      )}

      <div
        ref={displayPanelsRef}
        data-display-panels
        className="flex min-h-0 flex-1 flex-col sm:flex-row"
      >
        {queueOnLeft ? (
          <>
            {queueColumn}
            {nowPlayingPanel}
          </>
        ) : (
          <>
            {nowPlayingPanel}
            {queueColumn}
          </>
        )}
      </div>

      <div className="relative flex shrink-0 flex-col border-t border-white/10 bg-ink/95 backdrop-blur-sm">
        <div className="relative flex items-center justify-between px-4 py-2.5 sm:px-8 sm:py-3.5">
        <div className="flex items-center gap-2">
          <BrandMark size="sm" />
          <span className="font-display text-sm font-semibold tracking-tight">SpotiQueue</span>
          {showDonationFooter && (
            <div className="ml-3 flex min-w-0 items-center gap-2">
              <a
                href={SPONSOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-xs text-white/55 hover:text-white"
                onClick={() => {
                  markGuestDonationSeen()
                  setShowDonationFooter(false)
                }}
              >
                Support this project
              </a>
              <button
                type="button"
                className="shrink-0 text-xs text-white/35 hover:text-white"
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
        <div className="flex items-center gap-3">
          {displayTrackWithLyrics?.is_playing ? (
            <div className="flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-brand" />
              </span>
              <span className="text-xs text-white/55">Live</span>
            </div>
          ) : (
            <span className="rounded-full bg-white/[0.04] px-2.5 py-1 text-xs text-white/35">Paused</span>
          )}
          <button
            type="button"
            onClick={() => setTheme(displayMode === 'dark' ? 'light' : 'dark')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/30 transition-colors hover:bg-white/10 hover:text-white/55"
            title={displayMode === 'dark' ? 'Switch display to light' : 'Switch display to dark'}
            aria-label={displayMode === 'dark' ? 'Switch display to light' : 'Switch display to dark'}
          >
            {displayMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="text-sm leading-none text-white/30 transition-colors hover:text-white/55"
            title="Bigscreen help"
            aria-label="Bigscreen help"
          >
            ?
          </button>
        </div>
        </div>
      </div>
        </>
      )}
    </div>
  )
}
