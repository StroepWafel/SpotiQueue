import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button, buttonVariants } from './ui/button'
import { Input } from './ui/input'
import PageHeader from './PageHeader'
import { describeSpotifyRedirect, manualSpotifyCallbackPath, needsManualSpotifyCallback } from '@shared/spotifyRedirect.js'

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

function SpotifyConnect({ onStatusChange }) {
  const dialog = useDialog()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [disconnecting, setDisconnecting] = useState(false)
  const [pendingAuthUrl, setPendingAuthUrl] = useState('')
  const [callbackUrl, setCallbackUrl] = useState('')
  const [callbackError, setCallbackError] = useState('')
  const [finishing, setFinishing] = useState(false)

  useEffect(() => { checkStatus() }, [])

  const checkStatus = async () => {
    try {
      const response = await axios.get('/api/auth/status')
      setStatus(response.data)
      onStatusChange?.(!!response.data.connected)
    } catch (error) {
      setStatus({
        connected: false,
        hasRefreshToken: false,
        hasClientId: false,
        hasClientSecret: false
      })
    }
    finally { setLoading(false) }
  }

  const handleConnect = async () => {
    try {
      const response = await axios.get('/api/auth/authorize')
      if (needsManualSpotifyCallback(response.data.redirectUri, window.location)) {
        setPendingAuthUrl(response.data.authUrl)
        setCallbackUrl('')
        setCallbackError('')
        return
      }
      window.location.href = response.data.authUrl
    } catch (error) {
      dialog.alert('Could not start Spotify sign-in', error.response?.data?.error || 'Check your Spotify credentials in account settings.')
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

  const handleDisconnect = async () => {
    if (!(await dialog.confirm({ title: 'Disconnect Spotify?', body: 'Guests cannot queue songs until you connect Spotify again.', confirmLabel: 'Disconnect', danger: true }))) return
    setDisconnecting(true)
    try {
      await axios.post('/api/auth/disconnect')
      await checkStatus()
      dialog.alert('Spotify disconnected', 'Connect Spotify again to let guests queue songs.')
    } catch (error) {
      dialog.alert('Could not disconnect Spotify', error.response?.data?.error || error.message)
    }
    finally { setDisconnecting(false) }
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          Checking connection status...
        </CardContent>
      </Card>
    )
  }

  const showConnectButton = status?.hasClientId && status?.hasClientSecret
  const isConnected = status?.connected
  const manual = needsManualSpotifyCallback(status?.redirectUri, window.location)
  const fallback = status ? describeSpotifyRedirect(status, window.location) : null

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Spotify" description="Connect the Spotify account for this queue." />
      <Card>
        <CardContent className="space-y-3 pt-6 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Status</span>
            <span className="font-medium">
              {isConnected ? 'Connected' : showConnectButton ? 'Ready to connect' : 'App credentials needed'}
            </span>
          </div>
          {isConnected && (
            <div className="flex justify-between gap-4">
              <span className="shrink-0 text-muted-foreground">User ID</span>
              <span className="min-w-0 break-all text-right font-mono text-xs">{status?.userId || 'Not available'}</span>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">App credentials</span>
            <span className="font-medium">{showConnectButton ? 'Saved' : 'Missing'}</span>
          </div>

          {!showConnectButton && status && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-950 dark:text-amber-100">
              Add your Spotify Client ID and Client Secret in{' '}
              <a href="/account/settings?p=spotify" className="font-medium underline underline-offset-2">account settings</a>{' '}
              before connecting this queue.
            </p>
          )}
          {isConnected && (
            <p className="text-xs text-muted-foreground">The connection is active immediately. No restart is needed.</p>
          )}

          {!pendingAuthUrl && (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button onClick={handleConnect} disabled={!showConnectButton || disconnecting}>
                {isConnected ? 'Reconnect Spotify' : 'Connect Spotify'}
              </Button>
              {isConnected && (
                <Button variant="outline" onClick={handleDisconnect} disabled={disconnecting}>
                  {disconnecting ? 'Disconnecting…' : 'Disconnect'}
                </Button>
              )}
              {!isDemoMode && (
                <a href="/account/settings?p=spotify" data-press className={buttonVariants({ variant: 'outline' })}>
                  Account credentials
                </a>
              )}
            </div>
          )}
          {showConnectButton && manual && (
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
    </div>
  )
}

export default SpotifyConnect
