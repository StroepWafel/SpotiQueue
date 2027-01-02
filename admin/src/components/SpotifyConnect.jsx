import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { describeSpotifyRedirect, manualSpotifyCallbackPath, needsManualSpotifyCallback } from '@shared/spotifyRedirect.js'
import { Button, buttonVariants } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'
import { cn } from '@/lib/utils'
import ConfirmDialog from './ConfirmDialog'

/**
 * Per-queue Spotify user connection.
 * App credentials are managed in System settings.
 */
const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'
const CREDENTIALS_URL = '/account/settings?p=spotify'

function SpotifyConnect({ onStatusChange, active = true }) {
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [pendingAuthUrl, setPendingAuthUrl] = useState('')
  const [callbackUrl, setCallbackUrl] = useState('')
  const [callbackError, setCallbackError] = useState('')
  const [finishing, setFinishing] = useState(false)

  const load = async () => {
    try {
      const response = await axios.get('/api/auth/status')
      setStatus(response.data)
      onStatusChange?.(!!response.data.connected)
    } catch {
      setStatus({ connected: false, has_client_credentials: false })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('connected') === '1') {
      setMessage('Spotify connected for this queue.')
    }
    const oauthError = params.get('error')
    if (oauthError) {
      setError('Spotify connection failed. Try connecting again.')
    }
  }, [])

  useEffect(() => {
    if (active) load()
  }, [active])

  const connect = async () => {
    setError('')
    setBusy(true)
    try {
      const { data } = await axios.get('/api/auth/authorize')
      if (data.authUrl && needsManualSpotifyCallback(data.redirectUri, window.location)) {
        setPendingAuthUrl(data.authUrl)
        setCallbackUrl('')
        setCallbackError('')
        return
      }
      if (data.authUrl) {
        window.location.href = data.authUrl
        return
      }
      setError('Could not start Spotify authorization')
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to start authorization')
    } finally {
      setBusy(false)
    }
  }

  const finishManualCallback = (e) => {
    e.preventDefault()
    const path = manualSpotifyCallbackPath(callbackUrl)
    if (!path) {
      setCallbackError('Paste the full address from the Spotify tab. It starts with http://127.0.0.1 and contains code= and state=.')
      return
    }
    setCallbackError('')
    setFinishing(true)
    window.location.href = path
  }

  const disconnect = async () => {
    setBusy(true)
    setError('')
    try {
      await axios.post('/api/auth/disconnect')
      setMessage('Spotify disconnected for this queue.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to disconnect')
    } finally {
      setBusy(false)
      setConfirmDisconnect(false)
    }
  }

  if (loading) {
    return (
      <div className="panel-enter w-full">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">Checking connection…</CardContent>
        </Card>
      </div>
    )
  }

  const hasCreds = status?.has_client_credentials
  const isConnected = status?.connected
  const requireByo = status?.requireByo !== false
  const manual = needsManualSpotifyCallback(status?.redirectUri, window.location)
  const fallback = status ? describeSpotifyRedirect(status, window.location) : null
  const displayName = (status?.spotify_display_name || '').trim()
  const userId = status?.spotify_user_id || null

  return (
    <div className="panel-enter w-full space-y-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="font-display text-2xl font-semibold tracking-tight">Spotify</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Connect the Spotify account for this queue.
          </p>
        </CardContent>
      </Card>

      {message && (
        <div role="status" className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <Card>
        <CardContent className="space-y-3 pt-6 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Status</span>
            <span className="font-medium">
              {isConnected ? 'Connected' : hasCreds || !requireByo ? 'Ready to connect' : 'App credentials needed'}
            </span>
          </div>
          {isConnected && (
            <div className="flex justify-between gap-4">
              <span className="shrink-0 text-muted-foreground">Signed in as</span>
              <span className="min-w-0 text-right font-medium">
                {displayName || 'Spotify account'}
                {userId ? (
                  <span className="mt-0.5 block break-all font-mono text-xs font-normal text-muted-foreground">
                    {userId}
                  </span>
                ) : null}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">App credentials</span>
            <span className="font-medium">{hasCreds ? 'Saved' : requireByo ? 'Missing' : 'Platform'}</span>
          </div>

          {requireByo && !hasCreds && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-950 dark:text-amber-100">
              Add app credentials in{' '}
              <a href={CREDENTIALS_URL} className="font-medium underline underline-offset-2">System settings</a>{' '}
              before connecting.
            </p>
          )}

          {!pendingAuthUrl && (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={connect} disabled={busy || (requireByo && !hasCreds)}>
              {busy && !confirmDisconnect ? 'Connecting…' : isConnected ? 'Reconnect Spotify' : 'Connect Spotify'}
            </Button>
            {isConnected && (
              <Button variant="outline" onClick={() => setConfirmDisconnect(true)} disabled={busy}>
                Disconnect
              </Button>
            )}
            {!isDemoMode && (
              <a href={CREDENTIALS_URL} data-press className={cn(buttonVariants({ variant: 'outline' }))}>
                Spotify credentials
              </a>
            )}
          </div>
          )}
          {hasCreds && manual && (
            <div className="max-w-xl space-y-4 rounded-lg border border-border p-4 text-sm">
              <div className="space-y-2 text-muted-foreground">
                <p className="font-medium text-foreground">Connecting Spotify over plain HTTP</p>
                <p>
                  Spotify only accepts HTTPS redirect URIs, or HTTP on 127.0.0.1, so it cannot send you back to{' '}
                  <code className="break-all font-mono text-foreground">{fallback?.origin || window.location.origin}</code> directly.
                  For a direct connection, use an HTTPS domain or tunnel and set <code className="font-mono text-foreground">PUBLIC_ORIGIN</code> to it.
                </p>
              </div>
              {pendingAuthUrl && (
                <form onSubmit={finishManualCallback} className="space-y-4 border-t border-border pt-4" noValidate>
                  <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
                    <li>
                      <a href={pendingAuthUrl} target="_blank" rel="noopener noreferrer" className="admin-link font-medium underline">
                        Open Spotify in a new tab
                      </a>{' '}
                      and approve access.
                    </li>
                    <li>
                      That tab will try to open a 127.0.0.1 address. If it fails to load, copy the full address from its address bar and paste it below.
                      If it connects on its own, you are done.
                    </li>
                  </ol>
                  <div>
                    <label htmlFor="spotify-callback-url" className="mb-2 block font-medium">Address from the Spotify tab</label>
                    <Input
                      id="spotify-callback-url"
                      type="url"
                      value={callbackUrl}
                      onChange={(e) => { setCallbackUrl(e.target.value); setCallbackError('') }}
                      placeholder={`${status.redirectUri}?code=...&state=...`}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={!!callbackError}
                      aria-describedby={callbackError ? 'spotify-callback-error' : undefined}
                      className={callbackError ? 'field-shake font-mono' : 'font-mono'}
                    />
                    {callbackError && <p id="spotify-callback-error" role="alert" className="mt-2 text-red-600 dark:text-red-400">{callbackError}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={finishing}>
                      {finishing ? 'Connecting…' : 'Finish connecting'}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setPendingAuthUrl('')}>Cancel</Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect Spotify?"
        body="This queue will no longer have access to Spotify playback. Guests won't be able to add songs."
        confirmLabel="Disconnect"
        danger
        busy={busy}
        onConfirm={disconnect}
        onClose={() => setConfirmDisconnect(false)}
      />
    </div>
  )
}

export default SpotifyConnect
