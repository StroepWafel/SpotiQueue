import { useEffect, useState } from 'react'
import { SPONSOR_URL } from '../../../shared/donation.cjs'
import { isGuestDonationSeen, markGuestDonationSeen } from '../../../shared/donationGuest.js'

export default function DonationBanner() {
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    setHidden(isGuestDonationSeen())
  }, [])

  if (hidden) return null

  return (
    <motionBanner>
      <p className="text-sm">
        SpotiQueue is free to self-host.{' '}
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className="underline font-medium">
          Support development
        </a>
      </p>
      <button
        type="button"
        className="text-xs text-muted-foreground hover:text-foreground shrink-0"
        onClick={() => {
          markGuestDonationSeen()
          setHidden(true)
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