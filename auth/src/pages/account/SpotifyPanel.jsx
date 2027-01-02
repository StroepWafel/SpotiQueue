import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { normalizeSettingsParams } from '@/lib/settingsTabs'
import { useOnReactivate } from '@/lib/useSettingsSection'
import { takeAccountData } from '@/lib/accountPrefetch'
import api, { apiError, getInstanceAdminUrl } from '@/lib/api'
import { useSession } from '@/lib/session'
import Panel, { Loading } from '@/components/Panel'
import useSettingsSection from '@/lib/useSettingsSection'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import ConfirmDialog from '@/components/ConfirmDialog'
import SpotifyDeveloperAppHelp from '@/components/SpotifyDeveloperAppHelp'
import SpotifyRedirectUriField from '@/components/SpotifyRedirectUriField'
import { describeSpotifyRedirect } from '@shared/spotifyRedirect.js'

function RedirectFallbackNote({ status }) {
  const fallback = describeSpotifyRedirect(status, window.location)
  if (!fallback) return null
  if (fallback.kind === 'local') {
    return (
      <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
        Spotify does not accept localhost for redirect URIs, so SpotiQueue uses 127.0.0.1. Use an HTTPS domain or tunnel when you host SpotiQueue for other devices.
      </p>
    )
  }
  return (
    <div role="note" className="mt-3 space-y-2 border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">
      <p className="text-sm font-medium text-foreground">Why this address uses 127.0.0.1</p>
      <p>
        Spotify only accepts HTTPS redirect URIs, or HTTP on the loopback address 127.0.0.1. It would reject{' '}
        <code className="break-all font-mono text-foreground/80">{fallback.origin}</code>, so SpotiQueue uses this loopback address for now.
      </p>
      <p>
        To fix this, serve SpotiQueue over HTTPS with your own domain or a tunnel such as Cloudflare Tunnel, set{' '}
        <code className="font-mono text-foreground/80">PUBLIC_ORIGIN</code> to that HTTPS address, and restart. Then add the new redirect URI to your Spotify app.
      </p>
      <p>
        You can still connect Spotify over plain HTTP. Click Connect Spotify on a queue and follow the steps in its admin Spotify tab.
      </p>
    </div>
  )
}

const CALLBACK_ERRORS = {
  spotify_auth_invalid: 'That Spotify sign-in link expired. Try connecting again.',
  spotify_connection_failed: 'Could not connect Spotify. Check your app credentials and try again.'
}

export default function SpotifyPanel({ readOnly, active = true }) {
  const [params, setParams] = useSearchParams()
  const [callbackError] = useState(() => {
    const code = active ? params.get('error') : null
    return code ? CALLBACK_ERRORS[code] || 'Spotify sign-in was cancelled or failed.' : ''
  })
  useEffect(() => {
    if (!active || !params.has('error')) return
    const next = normalizeSettingsParams(params)
    next.delete('error')
    setParams(next, { replace: true })
  }, [params, setParams, active])
  const { instances } = useSession()
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const fields = useFieldErrors()

  const load = useCallback(async () => {
    try {
      const data = await takeAccountData('spotify')
      setStatus(data)
    } catch (err) {
      setError(apiError(err, 'Could not load Spotify credentials.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useOnReactivate(active, load)
  useSettingsSection('spotify', { active, ready: !loading })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    setMessage('')
    if (fields.fail({
      clientId: clientId.trim() ? '' : 'Enter your Client ID.',
      clientSecret: clientSecret.trim() ? '' : 'Enter your Client Secret.'
    })) return
    setBusy(true)
    try {
      await api.put('/api/platform/account/spotify/credentials', { clientId: clientId.trim(), clientSecret: clientSecret.trim() })
      setClientId('')
      setClientSecret('')
      setEditing(false)
      setMessage('Credentials saved.')
      await load()
    } catch (err) {
      setError(apiError(err, 'Could not save credentials.'))
    } finally {
      setBusy(false)
    }
  }

  const clear = async () => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api.delete('/api/platform/account/spotify/credentials')
      setMessage('Credentials cleared.')
      await load()
    } catch (err) {
      setError(apiError(err, 'Could not clear credentials.'))
    } finally {
      setBusy(false)
      setConfirmClear(false)
    }
  }

  const hasCreds = !!status?.has_client_credentials
  const showForm = status && (!hasCreds || editing)

  return (
    <Panel title="Spotify" description="Your Spotify Developer app credentials are shared by all of your queues.">
      <Notice className="mb-4">{callbackError}</Notice>
      {loading ? <Loading /> : (
        <fieldset disabled={readOnly} className="min-w-0 border-0 p-0">
          <section id="spotify-credentials" className="card scroll-mt-4 space-y-4">
            <div>
              <h2 className="font-medium text-foreground">App credentials</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Client ID and Secret from your Spotify Developer app. Spotify Premium is required.
              </p>
              {status?.client_id_hint ? <p className="mt-2 font-mono text-xs text-muted-foreground">{status.client_id_hint}</p> : null}
            </div>
            <Notice tone="success">{message}</Notice>
            <Notice>{error}</Notice>
            {showForm ? (
              <>
                <SpotifyDeveloperAppHelp />
                <form onSubmit={save} className="space-y-3" noValidate>
                  <SpotifyRedirectUriField redirectUri={status.redirectUri}><RedirectFallbackNote status={status} /></SpotifyRedirectUriField>
                  <Field
                    label="Client ID"
                    value={clientId}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => { setClientId(e.target.value); fields.clear('clientId') }}
                    error={fields.errors.clientId}
                    attempt={fields.attempt}
                  />
                  <Field
                    label="Client Secret"
                    type="password"
                    value={clientSecret}
                    autoComplete="new-password"
                    hint="Stored encrypted on this server."
                    onChange={(e) => { setClientSecret(e.target.value); fields.clear('clientSecret') }}
                    error={fields.errors.clientSecret}
                    attempt={fields.attempt}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save credentials'}</button>
                    {hasCreds ? (
                      <button type="button" onClick={() => { setEditing(false); setClientSecret(''); fields.reset() }} className="btn-secondary">Cancel</button>
                    ) : null}
                  </div>
                </form>
              </>
            ) : status ? (
              <div className="space-y-3">
                <SpotifyRedirectUriField redirectUri={status.redirectUri}><RedirectFallbackNote status={status} /></SpotifyRedirectUriField>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setEditing(true); setMessage(''); setError('') }} className="btn-secondary">Update credentials</button>
                  <button type="button" onClick={() => setConfirmClear(true)} className="btn-danger">Clear credentials</button>
                </div>
              </div>
            ) : null}
          </section>
        </fieldset>
      )}

      {instances.length === 0 ? (
        <div id="spotify-queues" className="scroll-mt-4 space-y-3 rounded-xl border border-dashed border-border px-5 py-8 text-center">
          <p className="text-sm text-muted-foreground">No queues yet.</p>
          {!readOnly ? <Link to="/create" className="link inline-block text-sm">Create a queue</Link> : null}
        </div>
      ) : (
        <section id="spotify-queues" className="card scroll-mt-4">
          <h2 className="font-medium text-foreground">Queues</h2>
          <ul className="mt-4 divide-y divide-border">
            {instances.map((inst) => (
              <li key={inst.slug} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{inst.display_name || inst.slug}</p>
                  <p className="truncate text-xs text-muted-foreground">/{inst.slug}</p>
                  <p className={`mt-0.5 text-xs ${inst.spotify_connected ? 'text-primary' : 'text-amber-700 dark:text-amber-200/80'}`}>
                    {inst.spotify_connected ? 'Spotify signed in' : 'Spotify not signed in'}
                  </p>
                </div>
                <a href={`${getInstanceAdminUrl(inst.slug)}?p=spotify`} className="btn-secondary shrink-0">Open admin</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmClear}
        danger
        title="Clear Spotify credentials?"
        body="Spotify will stop working until you save new ones."
        confirmLabel="Clear credentials"
        busy={busy}
        onConfirm={clear}
        onClose={() => setConfirmClear(false)}
      />
    </Panel>
  )
}
