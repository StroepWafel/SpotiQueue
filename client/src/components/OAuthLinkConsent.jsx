import { useEffect, useState } from 'react'
import axios, { queueHref } from '@/lib/api'

export default function OAuthLinkConsent() {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    axios.get('/api/oauth-link-consent/state')
      .then((res) => setState(res.data))
      .catch((e) => setError(e.message))
  }, [])

  async function respond(confirm) {
    setError('')
    const path = confirm ? '/api/oauth-link-consent/confirm' : '/api/oauth-link-consent/decline'
    try {
      await axios.post(path)
      window.location.href = queueHref()
    } catch (e) {
      setError(e.response?.data?.error || e.message)
    }
  }

  if (!state) {
    return (
      <div className="product-shell guest-gate">
        <p className="text-sm text-muted-foreground" role={error ? 'alert' : 'status'}>{error || 'Loading…'}</p>
      </div>
    )
  }

  if (!state.pending) {
    return (
      <div className="product-shell guest-gate">
        <div className="guest-gate-card space-y-4">
          <p>No OAuth link is waiting for approval.</p>
          <a href={queueHref()} className="text-sm text-primary underline-offset-2 hover:underline">Back to queue</a>
        </div>
      </div>
    )
  }

  return (
    <div className="product-shell guest-gate">
      <div className="guest-gate-card panel-enter">
        <h1 className="mb-2 font-display text-xl font-bold">Link OAuth to this device?</h1>
        <p className="mb-4 text-sm text-muted-foreground">
          You are signed in as a host while completing guest {state.provider} sign-in.
          Confirm to attach this OAuth identity to your current guest session.
        </p>
        {state.guest_email && <p className="mb-4 break-all text-sm">{state.guest_email}</p>}
        {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className="guest-primary flex-1" onClick={() => respond(true)}>Confirm</button>
          <button type="button" className="guest-secondary min-h-[44px] flex-1 text-sm font-medium" onClick={() => respond(false)}>Decline</button>
        </div>
      </div>
    </div>
  )
}
