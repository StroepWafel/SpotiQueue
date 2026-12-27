import { resetStore } from './store.js'

const link = 'font-medium text-primary hover:underline'

/** Banner for the static demo build. */
export default function DemoBanner({ href, label }) {
  const reset = () => {
    resetStore()
    window.location.reload()
  }
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-border/60 bg-primary/10 px-4 py-2 text-xs text-muted-foreground sm:text-sm">
      <span><span className="text-foreground/90">Demo queue</span>. Changes stay in this browser.</span>
      <span className="flex items-center gap-4">
        <a href={href} className={link}>{label}</a>
        <button type="button" onClick={reset} className={link}>Reset demo</button>
      </span>
    </div>
  )
}
