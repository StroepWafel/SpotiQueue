import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api, { apiError, getInstanceAdminUrl, getInstanceQueueUrl } from '@/lib/api'
import { spotifyConnectTarget } from '@/lib/spotifyConnect'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import { useUpdates } from '@/lib/updates'
import ConfirmDialog from '@/components/ConfirmDialog'
import DefaultQueueSetting from '@/components/DefaultQueueSetting'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import ProductHeader, { PAGE_SHELL } from '@/components/ProductHeader'

const SPOTIFY_ERRORS = {
  spotify_auth_failed: 'Spotify sign-in was cancelled or failed.',
  spotify_auth_invalid: 'That Spotify sign-in link expired. Try connecting again.',
  spotify_connection_failed: 'Could not connect Spotify. Check your app credentials and try again.'
}

const textAction = 'inline-flex min-h-[44px] items-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:min-h-0'

function InstanceCard({ instance, locked, onUpdated, onDeleted }) {
  const name = (instance.display_name || '').trim() || instance.slug
  const [mode, setMode] = useState(null)
  const [displayName, setDisplayName] = useState(name)
  const [confirmSlug, setConfirmSlug] = useState('')
  const [warnOpen, setWarnOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [needsCreds, setNeedsCreds] = useState(false)
  const fields = useFieldErrors()

  useEffect(() => setDisplayName(name), [name])

  const open = (next) => {
    setError('')
    setNeedsCreds(false)
    fields.reset()
    setMode(next)
  }

  const saveRename = async (e) => {
    e.preventDefault()
    if (fields.fail({ displayName: displayName.trim() ? '' : 'Enter a display name.' })) return
    setBusy('rename')
    setError('')
    try {
      const { data } = await api.patch(`/api/platform/instances/${instance.slug}`, { displayName: displayName.trim() })
      onUpdated(data.instance)
      setMode(null)
    } catch (err) {
      setError(apiError(err, 'Could not rename this queue.'))
    } finally {
      setBusy(null)
    }
  }

  const deleteInstance = async (e) => {
    e.preventDefault()
    if (fields.fail({ confirmSlug: confirmSlug.trim().toLowerCase() === instance.slug ? '' : `Type ${instance.slug} to confirm.` })) return
    setBusy('delete')
    setError('')
    try {
      await api.delete(`/api/platform/instances/${instance.slug}`, { data: { confirmSlug: confirmSlug.trim() } })
      onDeleted(instance.slug)
    } catch (err) {
      setError(apiError(err, 'Could not delete this queue.'))
      setBusy(null)
    }
  }

  const connectSpotify = async () => {
    setBusy('spotify')
    setError('')
    setNeedsCreds(false)
    try {
      const { data } = await api.get(`/api/platform/instances/${instance.slug}/spotify/authorize`)
      if (!data.authUrl) throw new Error('missing url')
      window.location.href = spotifyConnectTarget(data, instance.slug)
    } catch (err) {
      setNeedsCreds(err.response?.data?.code === 'byok_missing')
      setError(apiError(err, 'Could not start Spotify sign-in.'))
      setBusy(null)
    }
  }

  return (
    <article className="card">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg font-semibold text-foreground">{name}</h2>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">/{instance.slug}</p>
          <p className={`mt-1 text-xs ${instance.spotify_connected ? 'text-primary' : 'text-amber-700 dark:text-amber-200/80'}`}>
            {instance.spotify_connected ? 'Spotify signed in' : 'Spotify not signed in'}
          </p>
        </div>
        {!locked ? (
          <div className="flex flex-wrap gap-2">
            <a href={getInstanceAdminUrl(instance.slug)} className="btn-primary px-3">Manage queue</a>
            <a href={getInstanceQueueUrl(instance.slug)} className="btn-secondary">Open guest page</a>
          </div>
        ) : null}
      </div>

      <Notice className="mt-4">
        {error ? (
          <>
            {error}
            {needsCreds ? (
              <>
                {' '}
                <Link to="/settings?p=spotify" className="link">Open Spotify settings</Link>
              </>
            ) : null}
          </>
        ) : null}
      </Notice>

      {!locked && !mode ? (
        <div className="mt-5 flex flex-wrap gap-x-4 border-t border-border pt-4">
          <button type="button" onClick={() => open('rename')} className={textAction}>Rename</button>
          {instance.spotify_connected ? (
            <a href={`${getInstanceAdminUrl(instance.slug)}?p=spotify`} className={textAction}>Spotify settings</a>
          ) : (
            <button type="button" onClick={connectSpotify} disabled={busy === 'spotify'} className={textAction}>
              {busy === 'spotify' ? 'Opening Spotify…' : 'Connect Spotify'}
            </button>
          )}
          <button
            type="button"
            onClick={() => { setConfirmSlug(''); setWarnOpen(true) }}
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-red-600 underline-offset-2 hover:underline dark:text-red-400 sm:min-h-0"
          >
            Delete
          </button>
        </div>
      ) : null}

      <ConfirmDialog
        open={warnOpen}
        danger
        title="Delete this queue?"
        body="Deleting this queue is irreversible. Guest data, settings, and the Spotify connection for this room cannot be recovered."
        confirmLabel="Continue"
        onConfirm={() => { setWarnOpen(false); open('delete') }}
        onClose={() => setWarnOpen(false)}
      />

      {mode === 'rename' ? (
        <form onSubmit={saveRename} className="mt-5 space-y-3 border-t border-border pt-4" noValidate>
          <Field
            label="Display name"
            value={displayName}
            maxLength={80}
            autoFocus
            onChange={(e) => { setDisplayName(e.target.value); fields.clear('displayName') }}
            error={fields.errors.displayName}
            attempt={fields.attempt}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!!busy} className="btn-primary">{busy ? 'Saving…' : 'Save name'}</button>
            <button type="button" onClick={() => { setDisplayName(name); open(null) }} className="btn-secondary">Cancel</button>
          </div>
        </form>
      ) : null}

      {mode === 'delete' ? (
        <form onSubmit={deleteInstance} className="mt-5 space-y-3 border-t border-border pt-4" noValidate>
          <Field
            label={<>Type <span className="font-mono">{instance.slug}</span> to confirm deletion</>}
            value={confirmSlug}
            autoComplete="off"
            autoCapitalize="none"
            autoFocus
            onChange={(e) => { setConfirmSlug(e.target.value); fields.clear('confirmSlug') }}
            error={fields.errors.confirmSlug}
            attempt={fields.attempt}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!!busy || confirmSlug.trim().toLowerCase() !== instance.slug}
              className="inline-flex min-h-[44px] items-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
            >
              {busy ? 'Deleting…' : 'Delete queue'}
            </button>
            <button type="button" onClick={() => open(null)} className="btn-secondary">Cancel</button>
          </div>
        </form>
      ) : null}
    </article>
  )
}

export default function DashboardPage() {
  usePageTitle('Dashboard')
  const { user, instances, setInstances, readOnly, refresh } = useSession()
  const { status: updates } = useUpdates()
  const [params, setParams] = useSearchParams()
  const [spotifyError] = useState(() => SPOTIFY_ERRORS[params.get('error')] || '')

  useEffect(() => {
    refresh().catch(() => {})
  }, [refresh])

  useEffect(() => {
    if (params.get('error')) setParams({}, { replace: true })
  }, [params, setParams])

  return (
    <div className="product-shell flex min-h-dvh flex-col">
      <ProductHeader section="Dashboard" />
      <main className={`${PAGE_SHELL} flex-1 py-8 sm:py-10`}>
        <div className="panel-enter space-y-8">
          <div>
            <h1 className="font-display text-3xl font-semibold text-foreground">Your queues</h1>
            <p className="mt-1 break-all text-sm text-muted-foreground">{user?.email}</p>
          </div>

          <Notice>{spotifyError}</Notice>
          {readOnly ? <Notice tone="warning">This account is disabled. You can view your queues but cannot change them.</Notice> : null}
          {updates?.hasUnacknowledged ? (
            <Notice tone="success">
              New release notes are available. <Link to="/updates" className="link">Open updates</Link>
            </Notice>
          ) : null}

          {instances.length === 0 ? (
            <section className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
              <p className="text-muted-foreground">No queues yet.</p>
              {!readOnly ? (
                <Link to="/create" className="btn-primary mt-4 px-5 font-semibold">Create a queue</Link>
              ) : null}
            </section>
          ) : (
            <div className="space-y-4">
              {instances.map((inst) => (
                <InstanceCard
                  key={inst.slug}
                  instance={inst}
                  locked={readOnly}
                  onUpdated={(u) => setInstances((prev) => prev.map((row) => (row.slug === u.slug ? { ...row, ...u } : row)))}
                  onDeleted={(slug) => setInstances((prev) => prev.filter((row) => row.slug !== slug))}
                />
              ))}
              {!readOnly ? (
                <div className="pt-2">
                  <Link
                    to="/create"
                    data-press
                    className="inline-flex min-h-[44px] items-center rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/20 sm:min-h-9"
                  >
                    Create another queue
                  </Link>
                </div>
              ) : null}
            </div>
          )}

          {instances.length > 0 ? <DefaultQueueSetting instances={instances} readOnly={readOnly} /> : null}

          <p className="text-sm text-muted-foreground">
            Security and Spotify credentials live in <Link to="/settings" className="link">account settings</Link>.
          </p>
        </div>
      </main>
    </div>
  )
}
