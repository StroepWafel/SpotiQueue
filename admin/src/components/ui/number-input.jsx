import * as React from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const NumberInput = React.forwardRef(
  (
    {
      className,
      value,
      onChange,
      onBlur,
      min,
      max,
      step = 1,
      disabled = false,
      id,
      ...props
    },
    ref
  ) => {
    const stepNum = Number(step) || 1
    const minNum = min != null && min !== '' ? Number(min) : null
    const maxNum = max != null && max !== '' ? Number(max) : null

    const clamp = (n) => {
      let next = n
      if (minNum != null && Number.isFinite(minNum)) next = Math.max(minNum, next)
      if (maxNum != null && Number.isFinite(maxNum)) next = Math.min(maxNum, next)
      return next
    }

    const emit = (next) => {
      onChange?.({ target: { value: String(next) } })
    }

    const bump = (dir) => {
      if (disabled) return
      const current = parseFloat(value)
      const base = Number.isFinite(current) ? current : minNum ?? 0
      emit(clamp(base + dir * stepNum))
    }

    return (
      <div
        className={cn(
          'flex h-11 items-center sm:h-9 overflow-hidden rounded-md border border-input bg-transparent shadow-sm focus-within:ring-2 focus-within:ring-ring',
          disabled && 'cursor-not-allowed opacity-50',
          className
        )}
      >
        <input
          ref={ref}
          id={id}
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={value ?? ''}
          onChange={(e) => {
            const raw = e.target.value
            if (raw === '' || /^-?\d*\.?\d*$/.test(raw)) {
              onChange?.({ target: { value: raw } })
            }
          }}
          onBlur={(e) => {
            onBlur?.(e)
            if (value === '' || value == null) return
            const n = parseFloat(value)
            if (!Number.isFinite(n)) return
            const next = clamp(n)
            if (String(next) !== String(value)) emit(next)
          }}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-base tabular-nums sm:text-sm leading-none outline-none placeholder:text-muted-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          {...props}
        />
        <div className="flex shrink-0 flex-col justify-center border-l border-transparent pr-1">
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label="Increment"
            onClick={() => bump(1)}
            className="flex h-3.5 w-5 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none"
          >
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label="Decrement"
            onClick={() => bump(-1)}
            className="flex h-3.5 w-5 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none"
          >
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
      </div>
    )
  }
)
NumberInput.displayName = 'NumberInput'

export { NumberInput }
