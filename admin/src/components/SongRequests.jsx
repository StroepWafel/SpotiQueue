import { useState, useEffect, useCallback } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import CopyTrackIdButton from './CopyTrackIdButton'
import SongListTabSettings from './SongListTabSettings'
import { formatDisplayDateTimeFromUnixSeconds } from '@shared/formatDate'

function formatTime(ts) {
  return formatDisplayDateTimeFromUnixSeconds(ts)
}

export default function SongRequests({ onResolved }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState('error')
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await axios.get('/api/admin/songs/requests', { params: { status: 'pending' } })
      setRequests(data.requests || [])
    } catch (e) {
      setMessage(e.response?.data?.error || 'Failed to load requests')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const resolve = async (id, action) => {
    setBusyId(id)
    setMessage(null)
    try {
      const { data } = await axios.post(`/api/admin/songs/requests/${id}/${action}`)
      setMessage(data.message || (action === 'approve' ? 'Approved.' : 'Denied.'))
      setMessageType('success')
      load()
      if (action === 'approve' && onResolved) onResolved()
    } catch (e) {
      setMessage(e.response?.data?.error || 'Failed to update request')
      setMessageType('error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="w-full space-y-6">
      <SongListTabSettings mode="requests" />
      <Card>
        <CardContent className="pt-6">
          <h2 className="mb-1 text-lg font-semibold">Guest song requests</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Pending requests to add a song to the allowlist. Approve or deny each one.
          </p>

          {message && (
            <p className={cn('mb-4 rounded-lg p-3 text-sm',
              messageType === 'success' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive')}>
              {message}
            </p>
          )}

          {loading ? (
            <div className="py-12 text-center text-muted-foreground">Loading requests...</div>
          ) : requests.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">No pending requests.</div>
          ) : (
            <ul className="space-y-2">
              {requests.map((req) => (
                <li key={req.id} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {req.album_art && (
                      <img src={req.album_art} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{req.track_name || req.track_id}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {req.artist_name || '-'}
                        {req.requested_by ? ` · requested by ${req.requested_by}` : ''}
                        {req.fingerprint_id ? ' · guest device' : ''}
                      </div>
                      <div className="text-xs text-muted-foreground">Requested {formatTime(req.created_at)}</div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    <CopyTrackIdButton trackId={req.track_id} compact />
                    <Button
                      size="sm"
                      className="h-9 sm:h-9"
                      disabled={busyId === req.id}
                      onClick={() => resolve(req.id, 'approve')}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 text-destructive sm:h-9"
                      disabled={busyId === req.id}
                      onClick={() => resolve(req.id, 'deny')}
                    >
                      Deny
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
