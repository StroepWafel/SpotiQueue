import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { GUEST_AUTH_MODES, parseGuestAuthMode } from '@/lib/guestAuthModes'

const MODE_INDEX = Object.freeze({
  off: 0,
  required: 1,
  supplementary: 2
})

/** Smoothstep ease in-out (scalar “slerp” between discrete stops). */
function easeSegment(t) {
  return t * t * (3 - 2 * t)
}

function useAnimatedSegmentIndex(targetIndex) {
  const [displayIndex, setDisplayIndex] = useState(targetIndex)
  const posRef = useRef(targetIndex)
  const rafRef = useRef(null)

  useLayoutEffect(() => {
    const from = posRef.current
    const to = targetIndex
    if (Math.abs(from - to) < 0.001) return

    if (rafRef.current != null) cancelAnimationFrame(rafRef.current)

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

    if (reduced) {
      posRef.current = to
      setDisplayIndex(to)
      return
    }

    const durationMs = 220
    const start = performance.now()

    const tick = (now) => {
      const linear = Math.min(1, (now - start) / durationMs)
      const eased = easeSegment(linear)
      const next = from + (to - from) * eased
      posRef.current = next
      setDisplayIndex(next)
      if (linear < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        posRef.current = to
        setDisplayIndex(to)
        rafRef.current = null
      }
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
    }
  }, [targetIndex])

  return displayIndex
}

export default function GuestAuthModeSelect({ value, onChange, disabled, id, label, className }) {
  const mode = parseGuestAuthMode(value)
  const index = MODE_INDEX[mode] ?? 0
  const animatedIndex = useAnimatedSegmentIndex(index)
  const authActive = mode !== 'off'

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cn(
        'relative grid w-[12.75rem] shrink-0 grid-cols-3 rounded-lg border border-input bg-muted/50 p-0.5 sm:w-[14rem]',
        disabled && 'pointer-events-none opacity-50',
        className
      )}
    >
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0.5 left-0.5 rounded-md shadow-sm transition-colors duration-200 will-change-transform',
          authActive ? 'bg-primary' : 'bg-background ring-1 ring-border/50'
        )}
        style={{
          width: 'calc((100% - 0.25rem) / 3)',
          transform: `translate3d(calc(${animatedIndex} * 100%), 0, 0)`
        }}
      />
      {GUEST_AUTH_MODES.map((opt) => {
        const selected = mode === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative z-[1] min-w-0 rounded-md px-1 py-1.5 text-center text-[11px] font-medium leading-none whitespace-nowrap touch-manipulation sm:px-1.5 sm:text-xs',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
              'transition-colors duration-200',
              selected
                ? authActive
                  ? 'text-primary-foreground'
                  : 'text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
