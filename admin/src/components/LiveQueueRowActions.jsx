import { cn } from '@/lib/utils'
import CopyTrackIdButton from './CopyTrackIdButton'

/** Fixed-width trailing controls so copy / duration / menu align across Live queue rows. */
export default function LiveQueueRowActions({
  durationLabel = '',
  trackId,
  menu = null,
  className,
  onPointerDownStop
}) {
  return (
    <div
      className={cn('ml-auto flex shrink-0 items-center justify-end gap-1', className)}
      onPointerDown={onPointerDownStop}
    >
      <span
        className="hidden w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground sm:inline-block"
        aria-hidden={!durationLabel}
      >
        {durationLabel || '\u00a0'}
      </span>
      <div className="flex h-9 w-[3.75rem] shrink-0 items-center justify-end">
        <CopyTrackIdButton trackId={trackId} compact />
      </div>
      {menu ?? <span className="inline-block h-9 w-9 min-w-9 shrink-0" aria-hidden />}
    </div>
  )
}
