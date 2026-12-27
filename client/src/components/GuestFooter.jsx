import { Github, Heart } from 'lucide-react'
import { SPONSOR_URL } from '../../../shared/donation.cjs'

const legalEnabled =
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === '1' ||
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === 'true'

/**
 * Guest queue footer — compact donation row + project link (OSS default).
 * Set VITE_GUEST_LEGAL_FOOTER=true at build time to restore legal/contact links.
 */
export function GuestFooter({ publicConfig: _publicConfig, className = '' }) {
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
    <footer
      className={`border-t border-border/60 pt-3 mt-auto flex flex-col gap-2 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>SpotiQueue is free to self-host.</span>
        <a
          href={SPONSOR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-foreground/80 hover:text-foreground transition-colors"
        >
          <Heart className="h-3 w-3" aria-hidden />
          Donate
        </a>
        <span className="hidden sm:inline text-muted-foreground/70" aria-hidden>
          ·
        </span>
        <a
          href={SPONSOR_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-foreground transition-colors"
        >
          Support this project
        </a>
      </motionDiv>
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

function motionDiv({ className, children }) {
  return <div className={className}>{children}</div>
}