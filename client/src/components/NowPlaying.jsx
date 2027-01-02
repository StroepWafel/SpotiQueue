import { useState, useEffect, useRef } from 'react'
import { Music, Pause } from 'lucide-react'
import { getExtrapolatedProgressMs } from '@/lib/playbackPrediction'

function formatDuration(ms) {
  if (!ms || !Number.isFinite(ms)) return '0:00'
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`
}

function NowPlaying({ track, fetchedAt = null, playbackAnchor = null }) {
  const [progress, setProgress] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const trackRef = useRef(null)
  const anchorRef = useRef(null)

  useEffect(() => {
    trackRef.current = track
    anchorRef.current =
      playbackAnchor ??
      (track?._predicted
        ? { clientReceivedAt: fetchedAt ?? Date.now(), baseProgressMs: 0 }
        : null)

    if (!track?.duration_ms) {
      setProgress(0)
      setElapsedMs(0)
      return
    }

    const currentMs = getExtrapolatedProgressMs(track, anchorRef.current)
    setProgress((currentMs / track.duration_ms) * 100)
    setElapsedMs(currentMs)
  }, [track, fetchedAt, playbackAnchor])

  useEffect(() => {
    if (!track?.is_playing) return
    const timer = setInterval(() => {
      const t = trackRef.current
      if (!t?.duration_ms) return
      const currentMs = getExtrapolatedProgressMs(t, anchorRef.current)
      setProgress((currentMs / t.duration_ms) * 100)
      setElapsedMs(currentMs)
    }, 500)
    return () => clearInterval(timer)
  }, [track?.id, track?.is_playing, playbackAnchor])

  if (!track) {
    return (
      <div className="mb-8 border-b border-border pb-8">
        <div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-3">
          <Music className="h-8 w-8 opacity-30" />
          <p className="text-sm font-medium">Nothing playing</p>
        </div>
      </div>
    )
  }

  return (
    <div className="mb-8 border-b border-border pb-8">
      <div className="flex gap-3 sm:gap-4">
        {track.album_art ? (
          <img src={track.album_art} alt={track.album} className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg object-cover shrink-0" />
        ) : (
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg bg-muted flex items-center justify-center shrink-0">
            <Music className="h-8 w-8 sm:h-10 sm:w-10 text-muted-foreground" />
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-2">
          {track.is_playing ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
              </span>
              Now playing
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Pause className="h-2.5 w-2.5" />
              Paused
            </span>
          )}

          <div>
            <div className="font-semibold truncate">{track.name}</div>
            <div className="text-sm text-muted-foreground truncate">{track.artists}</div>
          </div>

          <div className="space-y-1">
            <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(Math.max(progress, 0), 100)}%`,
                  backgroundColor: track.is_playing ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground) / 0.4)'
                }}
              />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground font-mono">
              <span>{formatDuration(elapsedMs)}</span>
              <span>{formatDuration(track.duration_ms)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default NowPlaying
