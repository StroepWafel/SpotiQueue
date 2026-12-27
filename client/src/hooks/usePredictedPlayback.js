import { useEffect, useRef, useState } from 'react'
import {
  resolvePredictedNowPlaying,
  resolveLatchedDisplayTrack,
  filterQueueForDisplay,
  getNextQueueTrack,
  preloadAlbumArt,
  shouldPredictTrackEnd,
  isPredictionLatchExpired
} from '@/lib/playbackPrediction'

/**
 * Poll-friendly hook: swaps to the next queue item when local progress hits track end.
 * Server polls correct the display when they arrive.
 */
export function usePredictedPlayback(nowPlaying, fetchedAt, queue, tickMs = 100) {
  const [tick, setTick] = useState(0)
  const nowPlayingRef = useRef(nowPlaying)
  const fetchedAtRef = useRef(fetchedAt)
  const predictedAtRef = useRef(null)
  const latchRef = useRef(null)
  nowPlayingRef.current = nowPlaying
  fetchedAtRef.current = fetchedAt

  useEffect(() => {
    if (!nowPlaying?.duration_ms) return undefined
    const id = setInterval(() => setTick((n) => n + 1), tickMs)
    return () => clearInterval(id)
  }, [nowPlaying?.id, nowPlaying?.duration_ms, tickMs])

  void tick

  let resolved = resolvePredictedNowPlaying(
    nowPlayingRef.current,
    fetchedAtRef.current,
    queue
  )

  if (resolved.isPredicted && resolved.track?.id) {
    latchRef.current = {
      latchedFromId: resolved.predictedFromId,
      latchedToId: resolved.track.id,
      latchedAt: latchRef.current?.latchedToId === resolved.track.id
        ? (latchRef.current.latchedAt || Date.now())
        : Date.now()
    }
  } else if (nowPlaying?.id && latchRef.current?.latchedToId === nowPlaying.id) {
    latchRef.current = null
  } else if (latchRef.current && isPredictionLatchExpired(latchRef.current)) {
    latchRef.current = null
  } else if (latchRef.current && !resolved.isPredicted) {
    const latched = resolveLatchedDisplayTrack(nowPlayingRef.current, queue, latchRef.current)
    if (latched) resolved = latched
  }

  const { track: displayTrack, isPredicted, predictedFromId } = resolved

  if (isPredicted && !predictedAtRef.current) {
    predictedAtRef.current = Date.now()
  }
  if (!isPredicted) {
    predictedAtRef.current = null
  }

  const displayFetchedAt = isPredicted ? predictedAtRef.current : fetchedAtRef.current
  const displayQueue = filterQueueForDisplay(queue, displayTrack, predictedFromId)

  const nextTrack = getNextQueueTrack(queue, nowPlaying?.id)
  useEffect(() => {
    if (nextTrack?.album_art) preloadAlbumArt(nextTrack.album_art)
  }, [nowPlaying?.id, nextTrack?.album_art, nextTrack?.id])

  const predictionLatch = latchRef.current
  const isLatched = !!(
    predictionLatch?.latchedToId &&
    !isPredictionLatchExpired(predictionLatch)
  )

  return {
    displayTrack,
    displayQueue,
    displayFetchedAt,
    isPredicted,
    predictedFromId,
    shouldPredict: shouldPredictTrackEnd(nowPlaying, fetchedAt),
    predictionLatch: isLatched ? predictionLatch : null,
    isLatched
  }
}
