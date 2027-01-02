import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Loader2, Check, X, Music, Ban, ShieldOff, Clock } from 'lucide-react'
import CopyTrackIdButton from './CopyTrackIdButton'

function PrequeueManagement({ active = true }) {
  const [pending, setPending] = useState([])
  const [loading, setLoading] = useState(true)
  const [actionInProgress, setActionInProgress] = useState(null)
  const [cooldownInProgress, setCooldownInProgress] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!active) return undefined
    fetchPending()
    const interval = setInterval(fetchPending, 3000)
    return () => clearInterval(interval)
  }, [active])

  const fetchPending = async () => {
    try {
      const response = await axios.get('/api/prequeue/pending')
      setPending(response.data.pending)
      setError('')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not load prequeue requests.')
    } finally {
      setLoading(false)
    }
  }

  const runAction = async (prequeueId, request) => {
    setActionInProgress(prequeueId)
    setError('')
    try {
      await request()
      setPending((p) => p.filter((x) => x.id !== prequeueId))
    } catch (err) {
      setError(err.response?.data?.error || 'Action failed. Try again.')
    } finally {
      setActionInProgress(null)
    }
  }

  const approve = (prequeueId) =>
    runAction(prequeueId, () =>
      axios.post(`/api/prequeue/approve/${prequeueId}`, { approved_by: 'admin' })
    )

  const decline = (prequeueId) =>
    runAction(prequeueId, () =>
      axios.post(`/api/prequeue/decline/${prequeueId}`, { approved_by: 'admin' })
    )

  const banTrack = (prequeueId) => {
    return runAction(prequeueId, () => axios.post(`/api/prequeue/${prequeueId}/ban-track`))
  }

  const blockDevice = (prequeueId) => {
    return runAction(prequeueId, () => axios.post(`/api/prequeue/${prequeueId}/block-device`))
  }

  const forceCooldown = async (prequeueId) => {
    setCooldownInProgress(prequeueId)
    setError('')
    try {
      await axios.post(`/api/prequeue/${prequeueId}/force-cooldown`)
    } catch (err) {
      setError(err.response?.data?.error || 'Action failed. Try again.')
    } finally {
      setCooldownInProgress(null)
    }
  }

  if (loading) {
    return (
      <div className="w-full">
        <Card>
          <CardContent className="py-12 text-center">
            <Loader2 className="h-5 w-5 mx-auto animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Prequeue Requests</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Approve requests before they hit Spotify
          </p>
        </div>
        {pending.length > 0 && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-sm text-primary">
            {pending.length} pending
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </div>
      )}

      {pending.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            No pending requests
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {pending.map((request) => (
            <Card key={request.id}>
              <CardContent className="p-4">
                <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                  {request.album_art ? (
                    <img
                      src={request.album_art}
                      alt={request.track_name}
                      className="w-12 h-12 rounded object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded bg-muted flex items-center justify-center flex-shrink-0">
                      <Music className="h-5 w-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{request.track_name}</p>
                    <p className="text-sm text-muted-foreground truncate">{request.artist_name}</p>
                    {request.guest_label ? (
                      <p className="text-xs text-muted-foreground truncate">Requested by {request.guest_label}</p>
                    ) : null}
                    {request.approved_by && (
                      <p className="text-xs text-muted-foreground">Reviewed by: {request.approved_by}</p>
                    )}
                  </div>
                  <div className="flex w-full items-center justify-end gap-1.5 flex-shrink-0 sm:w-auto">
                    <CopyTrackIdButton trackId={request.track_id} compact />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-9 shrink-0 px-0 sm:h-9"
                      title="Ban track" aria-label="Ban track"
                      onClick={() => banTrack(request.id)}
                      disabled={actionInProgress === request.id}
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-9 shrink-0 px-0 sm:h-9"
                      title="Block device" aria-label="Block device"
                      onClick={() => blockDevice(request.id)}
                      disabled={actionInProgress === request.id || !request.fingerprint_id}
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-9 shrink-0 px-0 sm:h-9"
                      title="Force cooldown" aria-label="Force cooldown"
                      onClick={() => forceCooldown(request.id)}
                      disabled={cooldownInProgress === request.id || !request.fingerprint_id}
                    >
                      {cooldownInProgress === request.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      className="h-9 w-9 shrink-0 px-0 sm:h-9"
                      onClick={() => approve(request.id)}
                      title="Approve" aria-label={`Approve ${request.track_name}`}
                      disabled={actionInProgress === request.id}
                    >
                      {actionInProgress === request.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-9 w-9 shrink-0 px-0 sm:h-9"
                      onClick={() => decline(request.id)}
                      title="Decline" aria-label={`Decline ${request.track_name}`}
                      disabled={actionInProgress === request.id}
                    >
                      {actionInProgress === request.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

export default PrequeueManagement
