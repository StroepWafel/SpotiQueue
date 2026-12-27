import { useEffect, useState } from 'react'
import axios from '@/lib/api'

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
      window.location.href = queueHomeHref()
    } catch (e) {
      setError(e.response?.data?.error || e.message)
    }
  }

  if (!state) return <div className="p-8 text-center text-muted-foreground">Loading…</div>

  if (!state.pending) {
    return (
      <div className="p-8 max-w-md mx-auto">
        <p>No OAuth link is waiting for approval.</p>
        <a href={queueHomeHref()} className="text-sm underline">Back to queue</a>
      </div>
    )
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-6 shadow">
        <h1 className="text-xl font-bold mb-2">Link OAuth to this device?</h1>
        <p className="text-sm text-muted-foreground mb-4">
          You are signed in as a host while completing guest {state.provider} sign-in.
          Confirm to attach this OAuth identity to your current guest session.
        </p>
        {state.guest_email && <p className="text-sm mb-4">{state.guest_email}</p>}
        {error && <p className="text-sm text-destructive mb-3" role="alert">{error}</p>}
        <div className="flex gap-2">
          <button type="button" className="flex-1 rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={() => respond(true)}>Confirm</button>
          <button type="button" className="flex-1 rounded-md border px-4 py-2" onClick={() => respond(false)}>Decline</button>
        </div>
      </div>
    </div>
  )
}

function queueHomeHref() {
  const parts = window.location.pathname.split('/').filter(Boolean)
  if (!parts.length) return '/'
  return `/${parts[0]}`
}