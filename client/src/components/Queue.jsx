import { useState, useEffect, useMemo } from 'react'
import { ThumbsUp, ThumbsDown, Undo2 } from 'lucide-react'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { useGuestQueue } from '@/context/GuestQueueContext'
import {
  buildTimeUntilByQueueItem,
  computeTotalQueueWaitMs,
  formatCountdownMs
} from '@/lib/queueTimeEstimate'

function myTracksPrefKey(slug) {
  return `sq_my_songs_${slug || 'unknown'}`
}

function loadMyTracksPref(slug) {
  try {
    return localStorage.getItem(myTracksPrefKey(slug)) === '1'
  } catch {
    return false
  }
}

function saveMyTracksPref(slug, value) {
  try {
    localStorage.setItem(myTracksPrefKey(slug), value ? '1' : '0')
  } catch { /* ignore */ }
}

function Queue({ fingerprintReady, instanceSlug, queueTimeEstimates = {} }) {
  const {
    queueLoading,
    queueError,
    usingStaleCache,
    votesPollError,
    upNextAll,
    votes,
    userVotes,
    votingEnabled,
    downvoteEnabled,
    voteError,
    undoError,
    undoingId,
    castVote,
    undoTrack,
    refreshAll,
    displayTrack,
    displayPlaybackAnchor
  } = useGuestQueue()

  const { showQueueLength = false, showTimeUntil = false } = queueTimeEstimates
  const [estimateTick, setEstimateTick] = useState(0)

  useEffect(() => {
    if (!showQueueLength && !showTimeUntil) return undefined
    const id = setInterval(() => setEstimateTick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [showQueueLength, showTimeUntil])

  void estimateTick

  const timeUntilByItem = useMemo(
    () =>
      showTimeUntil
        ? buildTimeUntilByQueueItem(upNextAll, displayTrack, displayPlaybackAnchor)
        : new Map(),
    [showTimeUntil, upNextAll, displayTrack, displayPlaybackAnchor, estimateTick]
  )

  const totalQueueWaitMs = useMemo(
    () =>
      showQueueLength
        ? computeTotalQueueWaitMs(upNextAll, displayTrack, displayPlaybackAnchor)
        : 0,
    [showQueueLength, upNextAll, displayTrack, displayPlaybackAnchor, estimateTick]
  )

  const [myTracksOnly, setMyTracksOnly] = useState(() => loadMyTracksPref(instanceSlug))
  useEffect(() => {
    setMyTracksOnly(loadMyTracksPref(instanceSlug))
  }, [instanceSlug])

  const toggleMyTracks = () => {
    setMyTracksOnly((prev) => {
      const next = !prev
      saveMyTracksPref(instanceSlug, next)
      return next
    })
  }

  /** Server-set only (see applyViewerPersonalization). Do not vote on own rows. */
  const isMine = (track) => track.source === 'spotiqueue' && track.is_mine === true
  const canVoteOn = (track) =>
    track.votable && track.queue_item_id && !track._optimistic && !isMine(track)

  const upNext = myTracksOnly ? upNextAll.filter(isMine) : upNextAll

  const myTracksToggleLabel = myTracksOnly ? 'Show all songs' : 'Show my songs'

  const myTracksToggle = (
    <Button
      variant={myTracksOnly ? 'default' : 'outline'}
      size="sm"
      onClick={toggleMyTracks}
      aria-pressed={myTracksOnly}
      aria-label={myTracksToggleLabel}
      className="min-h-[36px] min-w-[130px] touch-manipulation"
    >
      {myTracksToggleLabel}
    </Button>
  )

  if (queueLoading && upNextAll.length === 0) {
    return (
      <div className="mt-8">
        <h2 className="font-display text-lg font-semibold mb-3">Up Next</h2>
        <p className="text-sm text-muted-foreground border-t border-border pt-4">
          Loading queue…
        </p>
      </div>
    )
  }

  if (upNextAll.length === 0) {
    const failedLoad = queueError && !usingStaleCache
    return (
      <div className="mt-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Up Next</h2>
          {myTracksToggle}
        </div>
        {failedLoad ? (
          <div className="border-t border-border pt-4 space-y-3">
            <p className="text-sm text-destructive" role="alert">
              {queueError}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => refreshAll()}>
              Retry
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground border-t border-border pt-4">
            Nothing queued yet. Search above to add the first song.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Up Next</h2>
          {showQueueLength && totalQueueWaitMs > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums" role="status">
              About {formatCountdownMs(totalQueueWaitMs)} of SpotiQueue songs ahead
            </p>
          )}
        </div>
        {myTracksToggle}
      </div>
      {usingStaleCache && queueError && (
        <p className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground" role="status">
          {queueError}
        </p>
      )}
      {votesPollError && (
        <p className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground" role="status">
          {votesPollError}
        </p>
      )}
      {voteError && (
        <p className="mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {voteError}
        </p>
      )}
      {undoError && (
        <p className="mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {undoError}
        </p>
      )}
      {upNext.length === 0 ? (
        <p className="text-sm text-muted-foreground border-t border-border pt-4">
          You haven&apos;t queued anything yet.
        </p>
      ) : (
        <div className="divide-y divide-border border-t border-border">
          {upNext.map((track) => {
            const canUndo =
              fingerprintReady &&
              track.source === 'spotiqueue' &&
              track.status === 'pending' &&
              isMine(track) &&
              !track._optimistic
            const voteKey = track.queue_item_id
            return (
              <div
                key={track.queue_item_id ?? `${track.id}-${track.position}`}
                className={cn(
                  'flex items-center gap-3 py-3 transition-opacity',
                  track._optimistic && 'opacity-80'
                )}
              >
                <span className="text-sm text-muted-foreground w-6 shrink-0">{track.position}</span>
                {track.album_art && (
                  <img src={track.album_art} alt="" className="w-10 h-10 sm:w-12 sm:h-12 rounded-lg object-cover shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate flex items-center gap-2">
                    <span className="truncate">{track.name}</span>
                    {track._optimistic && (
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Adding…
                      </span>
                    )}
                    {track.starting_soon && (
                      <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                        Starting soon
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-muted-foreground truncate">{track.artists}</div>
                  {showTimeUntil && track.queue_item_id && timeUntilByItem.has(String(track.queue_item_id)) && (
                    <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                      {formatCountdownMs(timeUntilByItem.get(String(track.queue_item_id)), { leadingMinus: true })}
                    </p>
                  )}
                </div>
                {track.source === 'spotify' && (
                  <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    From Spotify
                  </span>
                )}
                {canUndo && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => undoTrack(track.queue_item_id)}
                    aria-label={`Undo ${track.name}`}
                    disabled={undoingId === track.queue_item_id}
                    className="h-9 sm:h-8 px-2 touch-manipulation shrink-0"
                  >
                    <Undo2 className="h-4 w-4 sm:mr-1" />
                    <span className="hidden sm:inline">{undoingId === track.queue_item_id ? 'Undoing…' : 'Undo'}</span>
                  </Button>
                )}
                {votingEnabled && fingerprintReady && voteKey && canVoteOn(track) && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant={userVotes[voteKey] === 1 ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => castVote(voteKey, 1)}
                      aria-label={`Upvote ${track.name}`}
                      aria-pressed={userVotes[voteKey] === 1}
                      className="h-9 w-9 shrink-0 p-0 touch-manipulation sm:h-8 sm:w-8"
                    >
                      <ThumbsUp className={cn('h-4 w-4 shrink-0', userVotes[voteKey] === 1 && 'fill-current')} />
                    </Button>
                    {downvoteEnabled && (
                      <Button
                        variant={userVotes[voteKey] === -1 ? 'destructive' : 'outline'}
                        size="sm"
                        onClick={() => castVote(voteKey, -1)}
                        aria-label={`Downvote ${track.name}`}
                        aria-pressed={userVotes[voteKey] === -1}
                        className="h-9 w-9 shrink-0 p-0 touch-manipulation sm:h-8 sm:w-8"
                      >
                        <ThumbsDown
                          className={cn('h-4 w-4 shrink-0', userVotes[voteKey] === -1 && 'fill-current')}
                        />
                      </Button>
                    )}
                    <span
                      className={cn(
                        'inline-block w-8 shrink-0 text-center text-sm font-medium tabular-nums',
                        (votes[voteKey] ?? 0) < 0 && 'text-destructive'
                      )}
                    >
                      {votes[voteKey] ?? 0}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default Queue
