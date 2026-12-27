import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { buttonVariants } from './ui/button'

const HOST_ACTIONS = {
  not_configured: { href: '/account/settings?p=spotify', label: 'Add Spotify credentials' },
  invalid_credentials: { href: '/account/settings?p=spotify', label: 'Check Spotify credentials' },
  not_connected: { label: 'Connect Spotify' },
  reconnect_required: { label: 'Reconnect Spotify' }
}

export default function SpotifyUnavailable({ spotify }) {
  const [adminUrl, setAdminUrl] = useState(null)

  useEffect(() => {
    axios.get('/api/guest/host-access')
      .then((res) => {
        if (res.data?.is_host && res.data.admin_url) setAdminUrl(res.data.admin_url)
      })
      .catch(() => {})
  }, [])

  const action = HOST_ACTIONS[spotify.state]
  const transient = spotify.state === 'unreachable'

  return (
    <section role="status" className="mb-6 rounded-xl border bg-card p-6">
      <h2 className="text-base font-semibold">
        {transient ? 'Spotify is unavailable' : 'This queue is not ready yet'}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">{spotify.message}</p>
      <p className="mt-2 text-sm text-muted-foreground">
        You can queue songs here as soon as Spotify is available. This page updates on its own.
      </p>
      {adminUrl && action && (
        <a
          href={action.href || `${adminUrl}?p=spotify`}
          className={buttonVariants({ className: 'mt-4 h-11 sm:h-9' })}
        >
          {action.label}
        </a>
      )}
    </section>
  )
}
