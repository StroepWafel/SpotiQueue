export default function Notice({ tone = 'error', variant = 'themed', children, className = '' }) {
  if (!children) return null
  const ink = variant === 'ink'
  const tones = {
    error: ink ? 'border-red-500/30 bg-red-500/10 text-red-200' : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
    success: ink ? 'border-brand/30 bg-brand/10 text-fg/90' : 'border-brand/30 bg-brand/10 text-foreground',
    warning: ink ? 'border-amber-500/30 bg-amber-500/10 text-amber-100' : 'border-amber-500/40 bg-amber-500/10 text-foreground'
  }
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${tones[tone]} ${className}`}>
      {children}
    </div>
  )
}
