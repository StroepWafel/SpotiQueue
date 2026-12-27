import * as React from 'react'

const Switch = React.forwardRef(
  ({ className = '', checked = false, onCheckedChange, disabled = false, id, ...props }, ref) => (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      disabled={disabled}
      ref={ref}
      data-no-press
      onClick={() => !disabled && onCheckedChange?.(!checked)}
      {...props}
      style={{ boxSizing: 'border-box', width: 36, height: 20, padding: 2, border: 0, lineHeight: 0, display: 'inline-flex', alignItems: 'center' }}
      className={
        'relative before:absolute before:-inset-3 before:content-[\'\'] shrink-0 cursor-pointer appearance-none rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-50 ' +
        (checked ? 'bg-primary' : 'bg-input') +
        (className ? ` ${className}` : '')
      }
    >
      <span
        aria-hidden
        style={{ width: 16, height: 16, flexShrink: 0, transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
        className="pointer-events-none block rounded-full bg-background shadow-sm transition-transform duration-150 ease-out"
      />
    </button>
  )
)
Switch.displayName = 'Switch'

export { Switch }
