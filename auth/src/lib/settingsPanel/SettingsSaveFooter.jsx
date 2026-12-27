/** Sticky save bar matching instance admin Configuration footer. */
export function SettingsSaveFooter({
  dirty,
  saving,
  summary,
  detail,
  onDiscard,
  onSave,
  sidebarOffsetClass = 'md:left-52'
}) {
  if (!dirty) return null

  return (
    <footer
      className={`fixed bottom-0 left-0 right-0 z-40 border-t border-border/80 bg-background pb-safe shadow-[0_-8px_24px_rgba(0,0,0,0.35)] ${sidebarOffsetClass}`}
    >
      <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{summary}</p>
          {detail ? <p className="truncate text-xs text-muted-foreground">{detail}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onDiscard}
            disabled={saving}
            className="min-h-[44px] rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50 sm:min-h-9"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="min-h-[44px] rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-brand-dark disabled:opacity-50 sm:min-h-9 sm:px-4"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </footer>
  )
}
