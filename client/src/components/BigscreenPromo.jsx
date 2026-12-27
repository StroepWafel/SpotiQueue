import { useEffect, useState } from 'react'
import { MonitorPlay, X } from 'lucide-react'

const STORAGE_KEY = 'spotiqueue.bigscreenPromo.dismissed.v1'

/** Desktop, or tablet/phone landscape wide enough for the room display. */
function useBigscreenPromoVisible() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia(
      '(min-width: 768px), ((orientation: landscape) and (min-width: 600px))'
    )
    const sync = () => setVisible(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  return visible
}

function readDismissed() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Dismissible tour-style tip pointing at the header bigscreen control.
 * No overlay. Remembers dismissal in localStorage.
 */
export default function BigscreenPromo({ href }) {
  const mediaOk = useBigscreenPromoVisible()
  const [dismissed, setDismissed] = useState(true)

  useEffect(() => {
    setDismissed(readDismissed())
  }, [])

  if (!mediaOk || dismissed || !href) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      /* ignore */
    }
  }

  return (
    <div
      role="status"
      className="pointer-events-auto absolute left-0 top-full z-40 mt-2 w-[min(20.5rem,calc(100vw-1.5rem))] panel-enter"
    >
      {/* Arrow toward the header bigscreen icon */}
      <div
        className="absolute -top-1.5 left-[0.875rem] h-3 w-3 rotate-45 border-l border-t border-border bg-card"
        aria-hidden
      />
      <div className="relative flex items-start gap-3 rounded-xl border border-border bg-card px-3.5 py-3 shadow-[0_10px_40px_rgba(0,0,0,0.25)]">
        <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0 flex-1 text-sm leading-snug text-foreground">
          <a href={href} className="font-medium text-primary hover:underline">
            Click here for bigscreen mode
          </a>
          <span className="text-muted-foreground">. Put the party view on a TV or laptop.</span>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 -mr-1 -mt-1 rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground touch-manipulation"
          aria-label="Dismiss bigscreen tip"
          title="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

export { STORAGE_KEY as BIGSCREEN_PROMO_STORAGE_KEY }
