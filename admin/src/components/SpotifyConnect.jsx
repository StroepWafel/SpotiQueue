import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'

function SpotifyConnect() {
  const dialog = useDialog()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [disconnecting, setDisconnecting] = useState(false)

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
      window.location.href = response.data.authUrl
    } catch (error) {
      dialog.alert('Could not start Spotify sign-in', error.response?.data?.error || 'Check your Spotify credentials in account settings.')
    }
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
        {showConnectButton && (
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
