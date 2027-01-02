import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { hexToHsv, hsvToHex, withPreservedHue } from '@/lib/colorMath'

function clamp01(n) {
  return Math.max(0, Math.min(1, n))
}

function normHex(hex) {
  return String(hex || '#000000').toLowerCase()
}

const HEX_RE = /^#[0-9a-f]{6}$/i

/**
 * In-app colour picker: saturation/brightness pad, hue bar, and hex field.
 * HSV is internal while dragging; hex is derived for display and parent onChange.
 */
export default function ColorPicker({ value, onChange, disabled = false, className }) {
  const [open, setOpen] = useState(false)
  const [hexInput, setHexInput] = useState(value)
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const hsvRef = useRef(hsv)
  const rootRef = useRef(null)
  const padRef = useRef(null)
  const hueRef = useRef(null)
  const dragRef = useRef(null)
  const lastEmittedRef = useRef(normHex(value))

  hsvRef.current = hsv

  useEffect(() => {
    if (dragRef.current) return
    const incoming = normHex(value)
    if (incoming === lastEmittedRef.current) return
    lastEmittedRef.current = incoming
    setHexInput(value)
    setHsv((prev) => withPreservedHue(hexToHsv(value), prev.h))
  }, [value])

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const applyHsv = (next, { emit = false } = {}) => {
    setHsv(next)
    const nextHex = hsvToHex(next)
    setHexInput(nextHex)
    if (emit) {
      const normalized = normHex(nextHex)
      lastEmittedRef.current = normalized
      onChange?.(normalized)
    }
  }

  const padFromClient = (clientX, clientY) => {
    const rect = padRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return null
    return {
      s: clamp01((clientX - rect.left) / rect.width),
      v: clamp01(1 - (clientY - rect.top) / rect.height)
    }
  }

  const hueFromClient = (clientX) => {
    const rect = hueRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return null
    return clamp01((clientX - rect.left) / rect.width) * 360
  }

  const startPadDrag = (e) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = 'pad'
    const point = padFromClient(e.clientX, e.clientY)
    if (point) applyHsv({ ...hsvRef.current, ...point })
  }

  const startHueDrag = (e) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = 'hue'
    const h = hueFromClient(e.clientX)
    if (h != null) applyHsv({ ...hsvRef.current, h })
  }

  const onDragMove = (e) => {
    if (!dragRef.current) return
    if (dragRef.current === 'pad') {
      const point = padFromClient(e.clientX, e.clientY)
      if (point) applyHsv({ ...hsvRef.current, ...point })
    } else if (dragRef.current === 'hue') {
      const h = hueFromClient(e.clientX)
      if (h != null) applyHsv({ ...hsvRef.current, h })
    }
  }

  const endDrag = () => {
    if (!dragRef.current) return
    dragRef.current = null
    applyHsv(hsvRef.current, { emit: true })
  }

  const onPadKey = (e) => {
    const step = 0.02
    let { s, v } = hsvRef.current
    if (e.key === 'ArrowLeft') s -= step
    else if (e.key === 'ArrowRight') s += step
    else if (e.key === 'ArrowUp') v += step
    else if (e.key === 'ArrowDown') v -= step
    else return
    e.preventDefault()
    applyHsv({ ...hsvRef.current, s: clamp01(s), v: clamp01(v) }, { emit: true })
  }

  const onHueKey = (e) => {
    let { h } = hsvRef.current
    if (e.key === 'ArrowLeft') h -= 5
    else if (e.key === 'ArrowRight') h += 5
    else return
    e.preventDefault()
    applyHsv({ ...hsvRef.current, h: (h + 360) % 360 }, { emit: true })
  }

  const onHexChange = (raw) => {
    setHexInput(raw)
    if (HEX_RE.test(raw)) {
      applyHsv(withPreservedHue(hexToHsv(raw), hsvRef.current.h), { emit: true })
    }
  }

  const huePad = Math.round(hsv.h)
  const previewHex = hsvToHex(hsv)

  return (
    <div className={cn('relative', className)} ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Choose colour"
        className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm transition-colors hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span
          className="h-5 w-5 rounded-md border border-border/60 shadow-sm"
          style={{ backgroundColor: previewHex }}
          aria-hidden="true"
        />
        <span className="font-mono text-xs uppercase text-foreground">{previewHex}</span>
      </button>

      {open && !disabled && (
        <div className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-border bg-card p-3 shadow-lg">
          <div
            ref={padRef}
            className="relative h-36 w-full touch-none select-none rounded-lg"
            style={{
              backgroundColor: `hsl(${huePad} 100% 50%)`,
              backgroundImage: [
                'linear-gradient(to top, rgb(0, 0, 0), transparent)',
                'linear-gradient(to right, rgb(255, 255, 255), transparent)'
              ].join(', ')
            }}
            onPointerDown={startPadDrag}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div
              role="slider"
              tabIndex={0}
              aria-label="Saturation and brightness"
              aria-valuetext={`Saturation ${Math.round(hsv.s * 100)} percent, brightness ${Math.round(hsv.v * 100)} percent`}
              onKeyDown={onPadKey}
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md outline-none ring-offset-1 focus-visible:ring-2 focus-visible:ring-ring"
              style={{
                left: `${hsv.s * 100}%`,
                top: `${(1 - hsv.v) * 100}%`,
                backgroundColor: previewHex
              }}
            />
          </div>

          <div
            ref={hueRef}
            className="relative mt-3 h-3 w-full touch-none select-none rounded-full"
            style={{
              background:
                'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)'
            }}
            onPointerDown={startHueDrag}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div
              role="slider"
              tabIndex={0}
              aria-label="Hue"
              aria-valuetext={`Hue ${huePad} degrees`}
              onKeyDown={onHueKey}
              className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{
                left: `${(hsv.h / 360) * 100}%`,
                backgroundColor: hsvToHex({ ...hsv, s: 1, v: 1 })
              }}
            />
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Hex</span>
            <input
              type="text"
              value={hexInput}
              onChange={(e) => onHexChange(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              aria-label="Hex colour value"
              className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs uppercase text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
      )}
    </div>
  )
}
