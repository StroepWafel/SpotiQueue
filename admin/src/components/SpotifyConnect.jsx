import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { describeSpotifyRedirect, manualSpotifyCallbackPath, needsManualSpotifyCallback } from '@shared/spotifyRedirect.js'

function SpotifyConnect() {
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
    <Card>
      <CardContent className="pt-6">
        <div className="text-center mb-6">
          <div className="text-sm font-bold text-primary mb-4">SPOTIFY</div>
          {isConnected ? (
            <>
              <h2 className="text-xl font-semibold mb-2">Spotify Connected</h2>
              <p className="text-muted-foreground">Your Spotify account is connected. You can reconnect to refresh your token.</p>
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold mb-2">Connect Your Spotify Account</h2>
              <p className="text-muted-foreground">To queue songs, you need to connect your Spotify account.</p>
            </>
          )}
        </div>
        {showConnectButton && !pendingAuthUrl && (
          <div className="flex gap-2 justify-center flex-wrap mb-4">
            <Button onClick={handleConnect}>
              {isConnected ? 'Reconnect Spotify Account' : 'Connect Spotify Account'}
            </Button>
            {isConnected && (
              <Button variant="destructive" onClick={handleDisconnect} disabled={disconnecting}>
                {disconnecting ? 'Disconnecting...' : 'Disconnect Account'}
              </Button>
            )}
          </div>
        )}
        {showConnectButton && manual && (
          <div className="mx-auto mb-4 max-w-xl space-y-4 rounded-lg border p-4 text-sm">
            <div className="space-y-2 text-muted-foreground">
              <p className="font-medium text-foreground">Connecting Spotify over plain HTTP</p>
              <p>
                Spotify only accepts HTTPS redirect URIs, or HTTP on 127.0.0.1, so it cannot send you back to{' '}
                <code className="break-all font-mono text-foreground">{fallback?.origin || window.location.origin}</code> directly.
                For a direct connection, use an HTTPS domain or tunnel and set <code className="font-mono text-foreground">PUBLIC_ORIGIN</code> to it.
              </p>
            </div>
            {pendingAuthUrl && (
              <form onSubmit={finishManualCallback} className="space-y-4 border-t pt-4" noValidate>
                <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
                  <li>
                    <a href={pendingAuthUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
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
                    className="font-mono text-sm"
                  />
                  {callbackError && <p id="spotify-callback-error" role="alert" className="mt-2 text-red-600 dark:text-red-400">{callbackError}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={finishing} className="h-11 sm:h-9">
                    {finishing ? 'Connecting…' : 'Finish connecting'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setPendingAuthUrl('')} className="h-11 sm:h-9">Cancel</Button>
                </div>
              </form>
            )}
          </div>
        )}
        {!showConnectButton && status && (
          <div className="rounded-lg bg-destructive/10 text-foreground p-4 mb-4 text-sm">
            Add your Spotify Client ID and Client Secret in{' '}
            <a href="/account/settings?p=spotify" className="text-primary underline underline-offset-2">account settings</a>{' '}
            before connecting this queue.
          </div>
        )}
        {isConnected && (
          <div className="rounded-lg border p-4 mt-4">
            <h3 className="font-semibold mb-2">Connection Details</h3>
            <p className="text-sm"><strong>Status:</strong> Connected</p>
            <p className="text-sm"><strong>User ID:</strong> {status?.userId || 'Not available'}</p>
            <p className="text-xs text-muted-foreground mt-2">Connection is active immediately - no restart needed!</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default SpotifyConnect
