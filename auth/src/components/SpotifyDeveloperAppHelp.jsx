import { ChevronDown, CircleHelp } from 'lucide-react'

/**
 * Collapsible BYOK guide: Spotify Developer app steps.
 * Redirect URI is shown separately above Client ID / Secret (required field).
 * @param {{ variant?: 'ink' | 'themed', defaultOpen?: boolean }} props
 */
export default function SpotifyDeveloperAppHelp({
  variant = 'themed',
  defaultOpen = false,
}) {
  const isInk = variant === 'ink'
  const shell = isInk
    ? 'group rounded-xl border border-fg/15 bg-fg/[0.04] text-sm text-fg/85 open:border-brand/35 open:bg-brand/5'
    : 'group rounded-xl border border-border bg-card text-sm text-foreground open:border-primary/30 open:bg-primary/5'
  const summary = isInk
    ? 'flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 transition hover:bg-fg/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 group-open:rounded-b-none [&::-webkit-details-marker]:hidden'
    : 'flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-open:rounded-b-none [&::-webkit-details-marker]:hidden'
  const iconWrap = isInk
    ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand/35 bg-brand/10 text-brand'
    : 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary/10 text-primary'
  const title = isInk
    ? 'block font-display text-sm font-semibold leading-tight text-fg'
    : 'block font-display text-sm font-semibold leading-tight text-foreground'
  const subtitle = isInk
    ? 'mt-0.5 block text-xs text-fg/55'
    : 'mt-0.5 block text-xs text-muted-foreground'
  const chevron = isInk
    ? 'h-4 w-4 shrink-0 text-fg/45 transition-transform duration-200 group-open:rotate-180'
    : 'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180'
  const body = 'space-y-3 border-t border-fg/10 px-4 pb-4 pt-3'
  const muted = isInk ? 'text-fg/65' : 'text-muted-foreground'
  const strong = isInk ? 'text-fg/90' : 'text-foreground'
  const link = isInk
    ? 'font-semibold text-brand underline underline-offset-2 hover:text-brand/90'
    : 'font-semibold text-primary underline underline-offset-2 hover:text-primary/90'

  return (
    <details className={shell} open={defaultOpen || undefined}>
      <summary className={summary}>
        <span className={iconWrap} aria-hidden>
          <CircleHelp className="h-4 w-4" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className={title}>How to get these credentials</span>
          <span className={subtitle}>Two steps in the Spotify Developer Dashboard</span>
        </span>
        <ChevronDown className={chevron} aria-hidden />
      </summary>

      <div className={`${body} ${isInk ? '' : 'border-border'}`} role="note">
        <p className={muted}>
          Spotify requires an active <span className={strong}>Premium</span> subscription for
          Developer apps (and for SpotiQueue playback). Free accounts cannot create or keep these
          keys working. Spotify also caps shared apps in development mode and makes Extended Quota
          hard to get, so each self-hosted install uses its own Client ID and Secret.
          {' '}
          <a
            href="https://developer.spotify.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className={link}
          >
            Open the Spotify Developer Dashboard
          </a>
          {' '}
          and follow the steps below.
        </p>
        <ol className={`list-decimal space-y-2 pl-5 ${muted}`}>
          <li>
            Sign in with Premium and choose <span className={strong}>Create app</span>.
            Give it any name and description, then add the <span className={strong}>Redirect URI</span>
            {' '}shown in <span className={strong}>Required Redirect URI</span> on this page
            (Authorized redirect URI).
            Click <span className={strong}>Save</span> when done. Spotify will not let you save without that URI.
          </li>
          <li>
            Open the app, then <span className={strong}>Settings</span>.
            Copy the <span className={strong}>Client ID</span> and
            {' '}<span className={strong}>Client Secret</span> into SpotiQueue.
          </li>
        </ol>
        <p className={`text-xs ${muted}`}>
          Without that Redirect URI, Spotify will reject connect after you create a queue.
        </p>
      </div>
    </details>
  )
}
