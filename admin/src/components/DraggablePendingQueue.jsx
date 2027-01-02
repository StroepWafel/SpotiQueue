import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { Card, CardContent } from './ui/card'
import { cn } from '@/lib/utils'
import { GripVertical } from 'lucide-react'
import RowActionsMenu, { RowActionsMenuItem } from './RowActionsMenu'
import LiveQueueRowActions from './LiveQueueRowActions'

const DRAG_SCALE = 1.02
const SHIFT_MS = 280
const DROP_MS = 260
const SHIFT_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const DROP_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

function captureRowRects(listEl) {
  const map = new Map()
  listEl.querySelectorAll('[data-queue-row]').forEach((row) => {
    const id = row.getAttribute('data-queue-id')
    if (id) map.set(id, row.getBoundingClientRect())
  })
  return map
}

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Smoothly shift non-dragged rows out of the way (FLIP). Leave the dragged row alone. */
function applyNeighborFlip(listEl, beforeRects, draggingId) {
  if (prefersReducedMotion()) return

  listEl.querySelectorAll('[data-queue-row]').forEach((row) => {
    const id = row.getAttribute('data-queue-id')
    if (!id || id === draggingId) return
    const before = beforeRects.get(id)
    if (!before) return

    const after = row.getBoundingClientRect()
    const deltaY = before.top - after.top
    if (Math.abs(deltaY) < 0.5) return

    row.style.transition = 'transform 0s'
    row.style.transform = `translateY(${deltaY}px)`

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        row.style.transition = `transform ${SHIFT_MS}ms ${SHIFT_EASE}`
        row.style.transform = ''
      })
    })
  })
}

function QueueDragRow({
  track,
  index,
  isDragging,
  dragStyle,
  rowBusy,
  canRemove,
  modBusyId,
  cooldownBusyId,
  onBanTrack,
  onBlockDevice,
  onForceCooldown,
  onRemove,
  onPointerDown,
  formatDuration,
  TrackArt
}) {
  return (
    <Card
      className={cn(isDragging && 'shadow-md ring-1 ring-primary/20')}
      style={dragStyle}
    >
      <CardContent className="p-4">
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <button
            type="button"
            aria-label="Drag to reorder"
            className={cn(
              'flex h-10 w-6 shrink-0 touch-none cursor-grab select-none items-center justify-center rounded text-muted-foreground hover:bg-muted active:cursor-grabbing',
              isDragging && 'cursor-grabbing'
            )}
            onPointerDown={(e) => onPointerDown(e, track.queue_item_id)}
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <span className="w-5 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
            {index + 1}
          </span>
          <TrackArt src={track.album_art} alt={track.name} />
          <div className="min-w-0 flex-1 touch-pan-y">
            <p className="truncate font-medium">{track.name}</p>
            <p className="truncate text-sm text-muted-foreground">{track.artists}</p>
            {track.guest_label ? (
              <p className="truncate text-xs text-muted-foreground">Queued by {track.guest_label}</p>
            ) : null}
            {track.vote_score != null && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {track.vote_score > 0 ? `+${track.vote_score}` : track.vote_score} votes
              </p>
            )}
          </div>
          <LiveQueueRowActions
            durationLabel={formatDuration(track.duration_ms) || ''}
            trackId={track.id}
            onPointerDownStop={(e) => e.stopPropagation()}
            menu={(
              <RowActionsMenu
                label={`Actions for ${track.name}`}
                busy={
                  rowBusy
                  || modBusyId === track.queue_item_id
                  || cooldownBusyId === track.queue_item_id
                }
              >
                {({ close }) => (
                  <>
                    <RowActionsMenuItem
                      close={close}
                      disabled={modBusyId === track.queue_item_id}
                      onClick={() => onBanTrack?.(track.queue_item_id)}
                    >
                      Ban track
                    </RowActionsMenuItem>
                    <RowActionsMenuItem
                      close={close}
                      disabled={
                        modBusyId === track.queue_item_id
                        || !track.fingerprint_id
                      }
                      onClick={() => onBlockDevice?.(track.queue_item_id)}
                    >
                      Block device
                    </RowActionsMenuItem>
                    <RowActionsMenuItem
                      close={close}
                      disabled={
                        cooldownBusyId === track.queue_item_id
                        || modBusyId === track.queue_item_id
                        || !track.fingerprint_id
                      }
                      onClick={() => onForceCooldown?.(track.queue_item_id)}
                    >
                      Force cooldown
                    </RowActionsMenuItem>
                    {canRemove ? (
                      <RowActionsMenuItem
                        close={close}
                        destructive
                        disabled={rowBusy}
                        onClick={() => onRemove(track.queue_item_id)}
                      >
                        Remove from queue
                      </RowActionsMenuItem>
                    ) : null}
                  </>
                )}
              </RowActionsMenu>
            )}
          />
        </div>
      </CardContent>
    </Card>
  )
}

export default function DraggablePendingQueue({
  items,
  busy,
  modBusyId = null,
  cooldownBusyId = null,
  onBanTrack,
  onBlockDevice,
  onForceCooldown,
  onReorder,
  onRemove,
  formatDuration,
  TrackArt
}) {
  const [order, setOrder] = useState(() => items.map((t) => t.queue_item_id))
  const orderRef = useRef(order)
  orderRef.current = order

  const [dragId, setDragId] = useState(null)
  const [dragY, setDragY] = useState(0)
  const [dropping, setDropping] = useState(false)
  const listRef = useRef(null)
  const dragRef = useRef(null)
  const flipPendingRef = useRef(null)
  const pendingCommitRef = useRef(null)

  useEffect(() => {
    if (dragId || dropping) return
    const next = items.map((t) => t.queue_item_id)
    const committed = pendingCommitRef.current
    if (committed?.length) {
      const sameIds =
        next.length === committed.length && next.every((id) => committed.includes(id))
      const sameOrder =
        next.length === committed.length && next.every((id, i) => id === committed[i])
      if (sameOrder) {
        pendingCommitRef.current = null
      } else if (sameIds) {
        // Parent/server still on old order; keep the drag result until it catches up.
        setOrder(committed)
        orderRef.current = committed
        return
      } else {
        pendingCommitRef.current = null
      }
    }
    setOrder(next)
    orderRef.current = next
  }, [items, dragId, dropping])

  useLayoutEffect(() => {
    const pending = flipPendingRef.current
    if (!pending || !listRef.current) return
    flipPendingRef.current = null

    // Keep the dragged item under the pointer when its DOM slot jumps.
    if (pending.slotDelta) {
      dragRef.current = {
        ...dragRef.current,
        originY: (dragRef.current?.originY ?? 0) + pending.slotDelta
      }
      setDragY((prev) => prev - pending.slotDelta)
    }

    applyNeighborFlip(listRef.current, pending.beforeRects, pending.dragId)
  }, [order])

  const idToTrack = Object.fromEntries(items.map((t) => [t.queue_item_id, t]))
  const orderedTracks = order.map((id) => idToTrack[id]).filter(Boolean)

  const handlePointerDown = useCallback((e, id) => {
    if (!e.isPrimary) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (busy || dropping) return
    e.preventDefault()

    const startIndex = orderRef.current.indexOf(id)
    if (startIndex < 0) return
    if (!listRef.current) return

    pendingCommitRef.current = null
    dragRef.current = {
      id,
      startIndex,
      originY: e.clientY,
      pointerId: e.pointerId
    }
    setDropping(false)
    setDragId(id)
    setDragY(0)

    const onMove = (ev) => {
      if (!dragRef.current || ev.pointerId !== dragRef.current.pointerId) return
      if (!listRef.current) return

      setDragY(ev.clientY - dragRef.current.originY)

      const listEl = listRef.current
      const rows = [...listEl.querySelectorAll('[data-queue-row]')]
      if (!rows.length) return

      // Use layout offsets (ignore drag/FLIP transforms) so downward drags don't
      // treat the floating card's visual box as its list slot.
      const listTop = listEl.getBoundingClientRect().top
      const pointerY = ev.clientY - listTop + listEl.scrollTop

      let targetIndex = dragRef.current.startIndex
      for (let i = 0; i < rows.length; i++) {
        const top = rows[i].offsetTop
        const mid = top + rows[i].offsetHeight / 2
        if (pointerY < mid) {
          targetIndex = i
          break
        }
        targetIndex = i + 1
      }
      targetIndex = Math.max(0, Math.min(rows.length - 1, targetIndex))

      const from = orderRef.current.indexOf(dragRef.current.id)
      if (from < 0 || from === targetIndex) return

      const fromTop = rows[from]?.offsetTop
      const toTop = rows[targetIndex]?.offsetTop
      const slotDelta =
        fromTop != null && toTop != null ? toTop - fromTop : 0

      flipPendingRef.current = {
        beforeRects: captureRowRects(listEl),
        dragId: dragRef.current.id,
        slotDelta
      }
      dragRef.current.startIndex = targetIndex
      setOrder((prev) => {
        const next = [...prev]
        const [moved] = next.splice(from, 1)
        next.splice(targetIndex, 0, moved)
        orderRef.current = next
        return next
      })
    }

    const finishDrop = async () => {
      const orderedIds = [...orderRef.current]
      pendingCommitRef.current = orderedIds
      const reorderPromise = onReorder(orderedIds)
      dragRef.current = null
      setDragId(null)
      setDragY(0)
      setDropping(false)
      const ok = await reorderPromise
      if (ok === false) pendingCommitRef.current = null
    }

    const onUp = (ev) => {
      if (!dragRef.current || ev.pointerId !== dragRef.current.pointerId) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      document.body.style.userSelect = ''
      flipPendingRef.current = null

      const releaseY = ev.clientY - dragRef.current.originY
      setDragY(releaseY)

      if (prefersReducedMotion() || Math.abs(releaseY) < 1) {
        finishDrop()
        return
      }

      // Slide from the held position into the current list slot.
      setDropping(true)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setDragY(0)
        })
      })
      window.setTimeout(finishDrop, DROP_MS)
    }

    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [busy, dropping, onReorder])

  function rowBusy(id) {
    return busy === `remove-${id}` || busy === 'reorder'
  }

  return (
    <div ref={listRef} className="relative space-y-2">
      {orderedTracks.map((track, index) => {
        const isDragging = dragId === track.queue_item_id
        const dragStyle = isDragging
          ? {
              transform: `translateY(${dragY}px) scale(${DRAG_SCALE})`,
              transition: dropping
                ? `transform ${DROP_MS}ms ${DROP_EASE}`
                : 'none',
              zIndex: 20,
              position: 'relative',
              willChange: 'transform'
            }
          : undefined
        return (
          <div
            key={track.queue_item_id}
            data-queue-row
            data-queue-id={track.queue_item_id}
            className={cn(isDragging && 'relative z-20')}
          >
            <QueueDragRow
              track={track}
              index={index}
              isDragging={isDragging}
              dragStyle={dragStyle}
              rowBusy={rowBusy(track.queue_item_id)}
              modBusyId={modBusyId}
              cooldownBusyId={cooldownBusyId}
              onBanTrack={onBanTrack}
              onBlockDevice={onBlockDevice}
              onForceCooldown={onForceCooldown}
              canRemove
              onRemove={onRemove}
              onPointerDown={handlePointerDown}
              formatDuration={formatDuration}
              TrackArt={TrackArt}
            />
          </div>
        )
      })}
    </div>
  )
}
