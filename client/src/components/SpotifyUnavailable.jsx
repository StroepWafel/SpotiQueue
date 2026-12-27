import { buttonVariants } from './ui/button'

const HOST_ACTIONS = {
  not_configured: { href: '/account/settings?p=spotify', label: 'Add Spotify credentials' },
  invalid_credentials: { href: '/account/settings?p=spotify', label: 'Check Spotify credentials' },
  not_connected: { label: 'Connect Spotify' },
  reconnect_required: { label: 'Reconnect Spotify' }
}

export default function SpotifyUnavailable({ spotify, adminUrl }) {
  const action = HOST_ACTIONS[spotify.state]
  const transient = spotify.state === 'unreachable'

  return (
    <section role="status" className="rounded-xl border border-border bg-card/40 p-4 sm:p-6">
      <h2 className="font-display text-lg font-semibold">
        {transient ? 'Spotify is unavailable' : 'This queue is not ready yet'}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{spotify.message}</p>
      <p className="mt-2 text-sm text-muted-foreground">
        You can queue songs here as soon as Spotify is available. This page updates on its own.
      </p>
      {adminUrl && action && (
        <a
          href={action.href || `${adminUrl}?p=spotify`}
          data-press
          className={buttonVariants({ className: 'mt-4 h-11 sm:h-9' })}
        >
          {action.label}
        </a>
      )}
    </section>
  )
}
