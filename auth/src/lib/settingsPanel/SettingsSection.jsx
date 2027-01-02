/** Section card matching instance admin Configuration sections. */
export function SettingsSection({ id, title, description, children, className = '' }) {
  return (
    <section
      id={id}
      className={`scroll-mt-4 rounded-xl border border-border bg-card shadow-sm ${className}`.trim()}
    >
      <div className="p-6">
        {title ? <h3 className="mb-1 font-display text-lg font-semibold text-foreground">{title}</h3> : null}
        {description ? <p className="mb-4 text-sm text-muted-foreground">{description}</p> : null}
        <div>{children}</div>
      </div>
    </section>
  )
}
