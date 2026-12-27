import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button, buttonVariants } from './ui/button'
import PageHeader from './PageHeader'

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

function SpotifyConnect({ onStatusChange }) {
  const dialog = useDialog()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [disconnecting, setDisconnecting] = useState(false)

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
        </CardContent>
      </Card>
    </div>
  )
}

export default SpotifyConnect
