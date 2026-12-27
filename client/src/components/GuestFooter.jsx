import { useEffect, useState } from 'react'
import { Github } from 'lucide-react'
import { SPONSOR_URL } from '../../../shared/donation.cjs'
import { isGuestDonationSeen, markGuestDonationSeen } from '../../../shared/donationGuest.js'

const legalEnabled =
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === '1' ||
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === 'true'

/**
 * Guest queue footer. OSS default: donation (owner sponsor link, once per device) + GitHub only.
 * Set VITE_GUEST_LEGAL_FOOTER=true at build time to restore legal/contact links.
 */
export function GuestFooter({ publicConfig: _publicConfig, className = '' }) {
  const [showDonation, setShowDonation] = useState(false)

  useEffect(() => {
    setShowDonation(!isGuestDonationSeen())
  }, [])

  const legalLinks = legalEnabled
    ? [
        { href: '/terms', label: 'Terms' },
        { href: '/privacy', label: 'Privacy' },
        {
          href: import.meta.env.VITE_GUEST_CONTACT_EMAIL
            ? `mailto:${import.meta.env.VITE_GUEST_CONTACT_EMAIL}`
            : null,
          label: 'Contact'
        }
      ].filter((link) => link.href)
    : []

  return (
    <footer className={`mt-8 pt-4 flex flex-col gap-2 items-start ${className}`.trim()}>
      {showDonation && (
        <a
          href={SPONSOR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-muted-foreground hover:text-foreground"
          onClick={() => {
            markGuestDonationSeen()
            setShowDonation(false)
          }}
        >
          Support this project
        </a>
      )}
      {legalLinks.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {legalLinks.map((link) => (
            <a key={link.href} href={link.href} className="hover:text-foreground">
              {link.label}
            </a>
          ))}
        </div>
      )}
      <a
        href="https://github.com/stroepwafel/spotiqueue"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground/80 transition-colors"
      >
        <Github className="h-3.5 w-3.5" />
        GitHub
      </a>
    </footer>
  )
}