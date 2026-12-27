import { Github, Heart } from 'lucide-react'
import { SPONSOR_URL } from '../../../shared/donation.js'

const legalEnabled =
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === '1' ||
  import.meta.env.VITE_GUEST_LEGAL_FOOTER === 'true'

/**
 * Guest queue footer with a compact donation row + project link (OSS default).
 * Set VITE_GUEST_LEGAL_FOOTER=true at build time to restore legal/contact links.
 */
export function GuestFooter() {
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

  const link = 'inline-flex items-center gap-1.5 text-primary underline-offset-2 hover:underline'
  const dot = <span className="text-muted-foreground/60" aria-hidden>·</span>

  return (
    <footer className="mt-auto shrink-0 border-t border-border/60 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-muted-foreground">
        <span>SpotiQueue is free to self-host.</span>
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className={link}>
          <Heart className="h-3.5 w-3.5" aria-hidden />
          Donate
        </a>
        {dot}
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className={link}>
          Support this project
        </a>
        {legalLinks.map((item) => (
          <span key={item.href} className="contents">
            {dot}
            <a href={item.href} className={link}>{item.label}</a>
          </span>
        ))}
        {dot}
        <a href="https://github.com/stroepwafel/spotiqueue" target="_blank" rel="noopener noreferrer" className={link}>
          <Github className="h-3.5 w-3.5" aria-hidden />
          GitHub
        </a>
      </div>
    </footer>
  )
}
