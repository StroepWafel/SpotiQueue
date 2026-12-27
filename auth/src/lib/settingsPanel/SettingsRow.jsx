/** Single setting row (label + control), aligned like admin ConfigItem. */
export function SettingsRow({ label, help, dirty = false, children, below }) {
  const rowHighlight =
    dirty ? '-mx-2 rounded-md bg-primary/5 px-2 py-3 ring-1 ring-primary/20' : 'border-b border-border py-3 last:border-0'

  return (
    <div className={rowHighlight}>
      <div className="flex items-center gap-3 sm:gap-4">
        <div className="min-w-0 flex-1">
          {typeof label === 'string' ? (
            <span className="block font-medium leading-snug text-foreground">{label}</span>
          ) : (
            label
          )}
          {help ? <p className="mt-1 text-xs text-muted-foreground">{help}</p> : null}
        </div>
        {children != null ? (
          <div className="flex shrink-0 items-center justify-end self-center">{children}</div>
        ) : null}
      </div>
      {below}
    </div>
  )
}
