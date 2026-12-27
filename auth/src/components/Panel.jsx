export default function Panel({ title, description, actions, children }) {
  return (
    <div className="panel-enter space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-foreground">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </div>
  )
}

export function Loading({ label = 'Loading…' }) {
  return <p className="py-8 text-sm text-muted-foreground" role="status">{label}</p>
}
