import { useEffect, useState } from 'react'
import axios from '@/lib/api'

const DISMISS_KEY = 'spotiqueue-donation-dismiss'

export default function DonationBanner() {
  const [config, setConfig] = useState(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY) === '1')
    } catch {
      setDismissed(false)
    }
    axios.get('/api/config/public').then((r) => setConfig(r.data)).catch(() => {})
  }, [])

  if (!config?.donation_banner_enabled || !config.donation_url || dismissed) return null

  return (
    <motionBanner>
      <p className="text-sm">
        SpotiQueue is free to self-host.{' '}
        <a href={config.donation_url} target="_blank" rel="noopener noreferrer" className="underline font-medium">
          Support development
        </a>
      </p>
      <button
        type="button"
        className="text-xs text-muted-foreground hover:text-foreground shrink-0"
        onClick={() => {
          try { sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
          setDismissed(true)
        }}
      >
        Dismiss
      </button>
    </motionBanner>
  )
}

function motionBanner({ children }) {
  return (
    <motionDiv className="flex items-center justify-between gap-3 border-b bg-[var(--queue-card,oklch(0.97_0_0))] px-4 py-2 text-[var(--queue-fg,inherit)]">
      {children}
    </motionDiv>
  )
}

function motionDiv({ className, children }) {
  return <div className={className}>{children}</div>
}