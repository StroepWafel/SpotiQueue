import { useState, useEffect, useCallback } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import ConfirmDialog from './ConfirmDialog'
import { formatDisplayDateTime } from '@shared/formatDate'
import { useUrlSectionScroll } from '@/lib/useUrlSection'

const SECTIONS = ['add', 'requests', 'entries']

function formatAddedAt(iso) {
  return formatDisplayDateTime(iso, { fallback: '' })
}

export default function GuestAllowlist({ active = true }) {
  const [loading, setLoading] = useState(true)
  const [enabled, setEnabled] = useState(false)
  const [oauthRequired, setOauthRequired] = useState(false)
  const [entries, setEntries] = useState([])
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [emailInput, setEmailInput] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailSuccess, setEmailSuccess] = useState('')
  const [deviceInput, setDeviceInput] = useState('')
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [pendingRequests, setPendingRequests] = useState([])
  const [requestBusyId, setRequestBusyId] = useState(null)
  const [enableBusy, setEnableBusy] = useState(false)

  const loadAllowlist = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/guest-whitelist')
      setEnabled(!!res.data.enabled)
      setOauthRequired(!!res.data.oauth_required)
      setEntries(Array.isArray(res.data.entries) ? res.data.entries : [])
      try {
        const reqRes = await axios.get('/api/admin/guest-whitelist/requests', { params: { status: 'pending' } })
        setPendingRequests(Array.isArray(reqRes.data.requests) ? reqRes.data.requests : [])
      } catch {
        setPendingRequests([])
      }
      setError(null)
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load guest whitelist')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    loadAllowlist()
    const interval = setInterval(loadAllowlist, 8000)
    return () => clearInterval(interval)
  }, [active, loadAllowlist])

  useUrlSectionScroll(SECTIONS, { prefix: 'allowlist-', ready: !loading, active })

  const removeEntry = async (id) => {
    setBusyId(id)
    setError(null)
    try {
      const res = await axios.delete(`/api/admin/guest-whitelist/${id}`)
      setEntries(Array.isArray(res.data.entries) ? res.data.entries : [])
      setRemoveTarget(null)
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to remove guest')
    } finally {
      setBusyId(null)
    }
  }

  const turnOnAllowlist = async () => {
    setEnableBusy(true)
    setError(null)
    setEmailSuccess('')
    const wasEnabled = enabled
    setEnabled(true)
    try {
      await axios.put('/api/config/guest_whitelist_enabled', { value: 'true' })
    } catch (err) {
      setEnabled(wasEnabled)
      setError(err.response?.data?.error || 'Failed to turn on guest whitelist')
    } finally {
      setEnableBusy(false)
    }
  }

  const addDevice = async (e) => {
    e.preventDefault()
    const fingerprintId = deviceInput.trim()
    if (!fingerprintId) return
    setDeviceBusy(true)
    setError(null)
    setEmailSuccess('')
    try {
      const res = await axios.post('/api/admin/guest-whitelist', { fingerprint_id: fingerprintId })
      setEntries(Array.isArray(res.data.entries) ? res.data.entries : [])
      setDeviceInput('')
      setEmailSuccess('Device added to the whitelist.')
      await loadAllowlist()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add device')
    } finally {
      setDeviceBusy(false)
    }
  }

  const resolveRequest = async (id, action) => {
    setRequestBusyId(id)
    setError(null)
    try {
      const res = await axios.post(`/api/admin/guest-whitelist/requests/${id}/${action}`)
      if (Array.isArray(res.data.entries)) setEntries(res.data.entries)
      setPendingRequests(Array.isArray(res.data.requests) ? res.data.requests : [])
      if (action === 'approve') setEmailSuccess('Guest approved and added to the whitelist.')
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update request')
    } finally {
      setRequestBusyId(null)
    }
  }

  const addEmail = async (e) => {
    e.preventDefault()
    const email = emailInput.trim()
    if (!email) return
    setEmailBusy(true)
    setError(null)
    setEmailSuccess('')
    try {
      const res = await axios.post('/api/admin/guest-whitelist', { email })
      setEntries(Array.isArray(res.data.entries) ? res.data.entries : [])
      setEmailInput('')
      setEmailSuccess(`${email} added to the whitelist.`)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add email')
    } finally {
      setEmailBusy(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">Loading whitelist...</CardContent>
      </Card>
    )
  }

  return (
    <div className="w-full space-y-4">
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">Guest whitelist</h2>
            <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                {enabled
                  ? 'Invite-only mode is on. Only whitelisted guests can queue or vote.'
                  : 'Restrict queue access to approved guests.'}
              </p>
              {!enabled && (
                <Button
                  type="button"
                  className="min-h-[44px] w-full shrink-0 sm:min-h-0 sm:w-auto"
                  disabled={enableBusy}
                  onClick={turnOnAllowlist}
                >
                  {enableBusy ? 'Turning on…' : 'Turn on'}
                </Button>
              )}
            </div>
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          {emailSuccess && (
            <p className="text-sm text-primary" role="status">
              {emailSuccess}
            </p>
          )}

          <div id="allowlist-add" className="scroll-mt-4 space-y-3 empty:hidden">
          {enabled && (
            <form onSubmit={addDevice} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="allowlist-device" className="text-sm font-medium">
                  Allow by device ID
                </label>
                <p className="text-xs text-muted-foreground">
                  Paste the full device ID from the Devices tab (Allow copies it into the whitelist).
                </p>
                <input
                  id="allowlist-device"
                  type="text"
                  autoComplete="off"
                  value={deviceInput}
                  onChange={(ev) => setDeviceInput(ev.target.value)}
                  placeholder="Device fingerprint ID"
                  disabled={deviceBusy}
                  className="mt-2 min-h-[44px] w-full rounded-md border bg-background px-3 py-2 font-mono text-sm sm:h-9 sm:min-h-0"
                />
              </div>
              <Button
                type="submit"
                disabled={deviceBusy || !deviceInput.trim()}
                className="min-h-[44px] shrink-0 sm:h-9 sm:min-h-0"
              >
                {deviceBusy ? 'Adding…' : 'Add device'}
              </Button>
            </form>
          )}

          {oauthRequired && (
            <form onSubmit={addEmail} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="allowlist-email" className="text-sm font-medium">
                  Allow by email
                </label>
                <p className="text-xs text-muted-foreground">
                  Pre-approve a guest before they sign in. Uses their verified OAuth email.
                </p>
                <input
                  id="allowlist-email"
                  type="email"
                  autoComplete="email"
                  value={emailInput}
                  onChange={(ev) => setEmailInput(ev.target.value)}
                  placeholder="guest@example.com"
                  disabled={emailBusy}
                  className="mt-2 min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-base sm:h-9 sm:min-h-0 sm:text-sm"
                />
              </div>
              <Button
                type="submit"
                disabled={emailBusy || !emailInput.trim()}
                className="min-h-[44px] shrink-0 sm:h-9 sm:min-h-0"
              >
                {emailBusy ? 'Adding…' : 'Add email'}
              </Button>
            </form>
          )}

          </div>

          <div id="allowlist-requests" className="scroll-mt-4 empty:hidden">
          {enabled && pendingRequests.length > 0 && (
            <section className="space-y-3 rounded-lg border border-border p-4">
              <h3 className="text-sm font-semibold text-foreground">
                Access requests ({pendingRequests.length})
              </h3>
              <ul className="space-y-3">
                {pendingRequests.map((req) => (
                  <li key={req.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium">{req.label}</p>
                      <p className="text-xs text-muted-foreground font-mono" title={req.fingerprint_id}>
                        {req.display_id || req.fingerprint_id}
                      </p>
                      {req.message && (
                        <p className="mt-1 text-sm text-muted-foreground">{req.message}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-2">
                      <Button
                        size="sm"
                        className="h-9 sm:h-9"
                        disabled={requestBusyId === req.id}
                        onClick={() => resolveRequest(req.id, 'approve')}
                      >
                        {requestBusyId === req.id ? 'Working…' : 'Approve'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 sm:h-9"
                        disabled={requestBusyId === req.id}
                        onClick={() => resolveRequest(req.id, 'deny')}
                      >
                        Deny
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          </div>

          <div id="allowlist-entries" className="scroll-mt-4 space-y-3 empty:hidden">
          {enabled && entries.length === 0 && pendingRequests.length === 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-300" role="status">
              No guests whitelisted yet. Allow a device from the Devices tab, add an email, or approve a guest request.
            </p>
          )}
          {entries.length > 0 && (
            <ul className="divide-y rounded-lg border border-border">
              {entries.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{entry.label}</p>
                    <p className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground">
                      {entry.allowed_email && (
                        <span className="truncate font-mono">{entry.allowed_email}</span>
                      )}
                      {!entry.allowed_email && entry.display_id && (
                        <span className="truncate font-mono" title={entry.fingerprint_id}>
                          {entry.display_id}
                        </span>
                      )}
                      {!entry.allowed_email && !entry.display_id && entry.provider_account && entry.label !== entry.provider_account && (
                        <span className="truncate font-mono">{entry.provider_account}</span>
                      )}
                      {entry.created_at ? (
                        <span className="whitespace-nowrap">
                          {(entry.allowed_email || entry.display_id || (entry.provider_account && entry.label !== entry.provider_account)) ? '· ' : ''}
                          Added {formatAddedAt(entry.created_at)}
                        </span>
                      ) : null}
                    </p>
                    {entry.note && (
                      <p className="mt-1 text-xs text-muted-foreground">{entry.note}</p>
                    )}
                  </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 self-end sm:h-9 sm:self-auto"
                      disabled={busyId === entry.id}
                      onClick={(e) => (e.shiftKey ? removeEntry(entry.id) : setRemoveTarget(entry))}
                      aria-label={`Remove ${entry.label} (hold Shift to skip confirm)`}
                    >
                      {busyId === entry.id ? 'Removing…' : 'Remove'}
                    </Button>
                </li>
              ))}
            </ul>
          )}
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!removeTarget}
        title="Remove from whitelist?"
        body={
          removeTarget
            ? `${removeTarget.label} will no longer be able to queue or vote while invite-only mode is on.`
            : ''
        }
        confirmLabel={busyId ? 'Removing…' : 'Remove'}
        danger
        busy={!!busyId}
        shiftHint
        onConfirm={() => removeTarget && removeEntry(removeTarget.id)}
        onClose={() => !busyId && setRemoveTarget(null)}
      />
    </div>
  )
}
