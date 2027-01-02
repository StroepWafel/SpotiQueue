import { useCallback, useEffect, useState } from 'react'
import { useOnReactivate } from '@/lib/useSettingsSection'
import { takeAccountData } from '@/lib/accountPrefetch'
import api, { apiError } from '@/lib/api'
import { formatDisplayDateTime } from '@/lib/display'
import Panel, { Loading } from '@/components/Panel'
import Notice from '@/components/Notice'

export default function SessionsPanel({ readOnly, active = true }) {
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await takeAccountData('sessions')
      setSessions(data.sessions || [])
    } catch (err) {
      setError(apiError(err, 'Could not load sessions.'))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])
  useOnReactivate(active, load)

  const revoke = async (sid) => {
    setBusy(sid)
    setError('')
    try {
      if (sid === 'others') await api.post('/api/platform/sessions/revoke-others', {})
      else await api.delete(`/api/platform/sessions/${encodeURIComponent(sid)}`)
      setSessions((prev) => prev.filter((s) => (sid === 'others' ? s.current : s.sid !== sid)))
    } catch (err) {
      setError(apiError(err, 'Could not sign out that device.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel
      title="Active sessions"
      description="Devices signed in to your account. Revoke a session if you do not recognize it."
      actions={
        <button type="button" onClick={() => revoke('others')} disabled={readOnly || loading || !!busy || sessions.length <= 1} className="btn-secondary shrink-0">
          {busy === 'others' ? 'Signing out…' : 'Sign out all other devices'}
        </button>
      }
    >
      {loading ? <Loading label="Loading sessions…" /> : null}
      <Notice>
        {error ? <>{error} <button type="button" onClick={load} className="ml-1 underline">Retry</button></> : null}
      </Notice>
      {!loading && !error && sessions.length === 0 ? (
        <div className="card py-8 text-center text-sm text-muted-foreground">No active sessions found.</div>
      ) : null}
      <ul className="space-y-3">
        {sessions.map((s) => {
          const lastSeen = formatDisplayDateTime(s.lastSeenAt || s.createdAt, { fallback: '' })
          return (
            <li key={s.sid} className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-foreground">{s.label || 'Unknown browser'}</p>
                  {s.current ? <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">This device</span> : null}
                </div>
                {lastSeen ? <p className="mt-2 text-xs text-muted-foreground">Last seen {lastSeen}</p> : null}
                {s.lastIp ? <p className="mt-1 text-xs text-muted-foreground">IP address {s.lastIp}</p> : null}
              </div>
              {!s.current ? (
                <button type="button" onClick={() => revoke(s.sid)} disabled={readOnly || !!busy} className="btn-danger shrink-0">
                  {busy === s.sid ? 'Signing out…' : 'Sign out'}
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
