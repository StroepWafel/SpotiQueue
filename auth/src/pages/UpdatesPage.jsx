import { useEffect, useState } from 'react'
import api, { apiError } from '@/lib/api'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import { useUpdates } from '@/lib/updates'
import { externalLinkProps } from '@/lib/externalLink'
import { formatDisplayDate } from '@/lib/display'
import { SettingsRow, SettingsSection } from '@/lib/settingsPanel'
import { Switch } from '@/components/ui/switch'
import Notice from '@/components/Notice'
import ConfirmDialog from '@/components/ConfirmDialog'
import Field from '@/components/Field'
import { ReleaseNotesList } from '@/components/ReleaseNotes'
import ProductHeader, { PAGE_SHELL } from '@/components/ProductHeader'

const OPTIONS = [
  { key: 'uiUpdateEnabled', label: 'Show update button', help: 'Allow installing updates from this page.', needsUpdater: true },
  { key: 'trackMainEnabled', label: 'Track main branch', help: 'Install the newest commit on main instead of the latest release.' },
  { key: 'autoUpdateEnabled', label: 'Auto-update', help: 'Check every hour and install new updates automatically.', needsUpdater: true }
]

const INSTALL_NOTICES = {
  docker: 'This install runs in Docker. Run this command in the SpotiQueue folder on the host to update.',
  git: 'Updates from this page need SpotiQueue to run as a systemd service. To update by hand, run this command in the SpotiQueue folder and then restart SpotiQueue.',
  systemd: 'The update service is not installed yet. Run this command in the SpotiQueue folder on the host.',
  manual: 'Updates from this page need a git checkout run by systemd.'
}

function Command({ children }) {
  return <code className="mt-2 block break-words rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs text-foreground">{children}</code>
}

function LastRun({ run }) {
  if (!run || run.status === 'running') return null
  const when = formatDisplayDate(run.finishedAt || run.startedAt)
  const test = run.fake || run.ref === 'test'
  if (run.status === 'succeeded') {
    return (
      <p className="text-sm text-muted-foreground">
        {test ? `Last test update finished on ${when}. The current version is still installed.` : `Last update to ${run.ref} finished on ${when}.`}
      </p>
    )
  }
  return (
    <Notice>
      {test ? `The test update on ${when} failed.` : `The update to ${run.ref} on ${when} failed.`} {run.message || 'Check .deploy/update.log on the host.'}
    </Notice>
  )
}

export default function UpdatesPage() {
  usePageTitle('Updates')
  const { readOnly } = useSession()
  const { status, error: loadError, loading, load, acknowledge } = useUpdates()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const [settings, setSettings] = useState({})
  const [confirmUpdate, setConfirmUpdate] = useState(false)
  const [webhookSecret, setWebhookSecret] = useState('')
  const [updating, setUpdating] = useState(false)

  useEffect(() => {
    if (status?.settings) setSettings(status.settings)
  }, [status])

  useEffect(() => {
    if (status?.updater?.running) setUpdating(true)
  }, [status])

  useEffect(() => {
    if (!updating) return undefined
    let stopped = false
    const timer = setInterval(async () => {
      try {
        const { data } = await api.get('/api/platform/releases/updater')
        if (stopped || data.running) return
        setUpdating(false)
        if (data.lastRun?.status === 'succeeded') {
          window.location.reload()
          return
        }
        setMessage('')
        await load({ quiet: true })
      } catch {
        // The server is restarting.
      }
    }, 3000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [updating, load])

  const run = async (name, fallback, fn) => {
    setError('')
    setMessage('')
    setBusy(name)
    try {
      await fn()
    } catch (err) {
      setError(apiError(err, fallback))
    } finally {
      setBusy(null)
    }
  }

  const markRead = (tag) => run('ack', 'Could not mark release notes as read.', async () => {
    await acknowledge(tag)
    setMessage('Release notes marked as read.')
  })

  const toggle = (key, value) => {
    setSettings((s) => ({ ...s, [key]: value }))
    run(key, 'Could not save update preferences.', async () => {
      try {
        const { data } = await api.patch('/api/platform/releases/settings', { [key]: value })
        setSettings(data.settings)
        await load({ quiet: true })
        setMessage('Update preferences saved.')
      } catch (err) {
        setSettings((s) => ({ ...s, [key]: !value }))
        throw err
      }
    })
  }

  const saveWebhookSecret = (value) => run('webhook', 'Could not save the webhook secret.', async () => {
    const { data } = await api.patch('/api/platform/releases/settings', { webhookSecret: value })
    setSettings(data.settings)
    setWebhookSecret('')
    await load({ quiet: true })
    setMessage(value ? 'Webhook secret saved.' : 'Webhook secret removed.')
  })

  const triggerUpdate = () => run('update', 'The update failed to start.', async () => {
    try {
      await api.post('/api/platform/releases/trigger-update', {})
      setUpdating(true)
    } finally {
      setConfirmUpdate(false)
    }
  })

  const pending = status?.releasesSinceAcknowledged || []
  const repoUrl = status ? `https://github.com/${status.repo}` : ''
  const updater = status?.updater || {}
  const target = status?.updateTarget
  const testUpdate = target?.kind === 'test' || !!settings.fakeUpdateEnabled
  const targetLabel = testUpdate ? 'test update' : target?.kind === 'branch' ? 'main' : target?.ref
  const canUpdate = !!settings.uiUpdateEnabled && (!!updater.supported || testUpdate)

  return (
    <div className="product-shell flex min-h-dvh flex-col">
      <ProductHeader section="Updates" />
      <main className={`${PAGE_SHELL} flex-1 py-8 sm:py-10`}>
        <div className="panel-enter space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-semibold text-foreground">Updates</h1>
              <p className="mt-1 text-sm text-muted-foreground">Release notes and update options for this install.</p>
            </div>
            <button type="button" onClick={() => load({ refresh: true })} disabled={loading || updating} className="btn-secondary shrink-0">
              {loading ? 'Checking…' : 'Check again'}
            </button>
          </div>

          <Notice>{error || loadError}</Notice>
          <Notice tone="success">{message}</Notice>
          {!status && loading ? <p className="text-sm text-muted-foreground">Checking GitHub releases…</p> : null}

          {status ? (
            <>
              <Notice tone="warning">{status.checkError}</Notice>
              <section className="card space-y-5">
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">Running version</dt>
                    <dd className="mt-1 font-display text-lg font-semibold">v{status.runningVersion}</dd>
                    {status.runningCommit ? <dd className="font-mono text-xs text-muted-foreground">{status.runningCommit}</dd> : null}
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{testUpdate ? 'Test update' : settings.trackMainEnabled ? 'Main branch' : 'Latest release'}</dt>
                    <dd className="mt-1 font-display text-lg font-semibold">
                      {testUpdate
                        ? 'Available'
                        : settings.trackMainEnabled
                          ? (target?.commit ? target.commit.slice(0, 7) : 'Unknown')
                          : (status.latestRelease?.tag || 'None found')}
                    </dd>
                    {testUpdate ? (
                      <dd className="text-xs text-primary">Test update available</dd>
                    ) : target && (target.kind === 'tag' || target.commit) ? (
                      <dd className={`text-xs ${status.updateAvailable ? 'text-primary' : 'text-muted-foreground'}`}>
                        {target.known === false ? 'Running commit unknown' : status.updateAvailable ? 'Update available' : 'Up to date'}
                      </dd>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">Repository</dt>
                    <dd className="mt-1 truncate">
                      <a href={repoUrl} className="link" {...externalLinkProps(repoUrl)}>{status.repo}</a>
                    </dd>
                  </div>
                </dl>

                {updating ? (
                  <Notice tone="warning">
                    {testUpdate || updater.lastRun?.fake || updater.lastRun?.ref === 'test'
                      ? 'Running a test update. This page reloads when it finishes. The current version stays installed.'
                      : 'Updating SpotiQueue. This page reloads when the update finishes.'}
                  </Notice>
                ) : (
                  <>
                    {testUpdate ? (
                      <Notice tone="warning">This is a test update. Installing it does not change the version, the branch or the database.</Notice>
                    ) : null}
                    {updater.supported || testUpdate ? null : (
                      <div className="rounded-lg border border-border bg-background/40 px-4 py-3 text-sm text-muted-foreground">
                        <p>{INSTALL_NOTICES[updater.kind] || INSTALL_NOTICES.manual}</p>
                        {updater.command ? <Command>{updater.command}</Command> : null}
                      </div>
                    )}
                    {canUpdate && status.updateAvailable ? (
                      <button type="button" disabled={readOnly || !!busy} onClick={() => setConfirmUpdate(true)} className="btn-primary">
                        {testUpdate ? 'Install test update' : `Update to ${targetLabel}`}
                      </button>
                    ) : null}
                    <LastRun run={updater.lastRun} />
                  </>
                )}
              </section>

              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-semibold">Release notes</h2>
                  {pending.length ? (
                    <button type="button" disabled={readOnly || !!busy} onClick={() => markRead(pending[0].tag)} className="btn-secondary">
                      {busy === 'ack' ? 'Saving…' : 'Mark as read'}
                    </button>
                  ) : null}
                </div>
                <ReleaseNotesList releases={status.releases} unread={pending} />
              </section>

              <SettingsSection
                title="Update options"
                description={
                  <>
                    Setup and manual steps are in the{' '}
                    <a href={`${repoUrl}/blob/HEAD/oss-migration/UPDATING.md`} className="link" {...externalLinkProps(repoUrl)}>update guide</a>.
                  </>
                }
              >
                {OPTIONS.filter((o) => updater.supported || !o.needsUpdater).map((o) => (
                  <SettingsRow
                    key={o.key}
                    label={o.label}
                    help={o.key === 'trackMainEnabled' && !updater.supported ? 'Look for new commits on main instead of new releases.' : o.help}
                  >
                    <Switch
                      checked={!!settings[o.key]}
                      onCheckedChange={(v) => toggle(o.key, v)}
                      disabled={readOnly || !!busy}
                      aria-label={o.label}
                    />
                  </SettingsRow>
                ))}
                <SettingsRow
                  label="Pretend an update is available"
                  help="Developer setting. Shows a test update on this page. Installing it runs through the usual progress and restart, then leaves the current version in place."
                >
                  <Switch
                    checked={!!settings.fakeUpdateEnabled}
                    onCheckedChange={(v) => toggle('fakeUpdateEnabled', v)}
                    disabled={readOnly || !!busy}
                    aria-label="Pretend an update is available"
                  />
                </SettingsRow>
                {settings.trackMainEnabled && updater.supported ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (webhookSecret.trim()) saveWebhookSecret(webhookSecret.trim())
                    }}
                    className="mt-4 space-y-3"
                  >
                    <div className="text-sm text-muted-foreground">
                      <p>To update as soon as main changes, add a GitHub push webhook with this URL and turn on auto-update.</p>
                      <Command>{`${window.location.origin}/api/platform/releases/github-webhook`}</Command>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <Field
                        className="flex-1"
                        label="Webhook secret"
                        type="password"
                        autoComplete="new-password"
                        maxLength={512}
                        value={webhookSecret}
                        disabled={readOnly}
                        onChange={(e) => setWebhookSecret(e.target.value)}
                        placeholder={settings.webhookSecretConfigured ? 'Saved. Type to replace.' : ''}
                        hint="Use the same secret on the GitHub webhook."
                      />
                      <div className="flex flex-wrap gap-2 sm:mt-7">
                        <button type="submit" disabled={readOnly || !!busy || !webhookSecret.trim()} className="btn-secondary">
                          {busy === 'webhook' ? 'Saving…' : 'Save secret'}
                        </button>
                        {settings.webhookSecretConfigured ? (
                          <button type="button" disabled={readOnly || !!busy} onClick={() => saveWebhookSecret('')} className="btn-secondary">
                            Remove secret
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </form>
                ) : null}
              </SettingsSection>
            </>
          ) : null}
        </div>
      </main>
      <ConfirmDialog
        open={confirmUpdate}
        title={testUpdate ? 'Install the test update?' : `Update to ${targetLabel}?`}
        body={testUpdate
          ? 'This is a test update. SpotiQueue goes through the usual progress and restart, then keeps the current version. The checkout, branch and database stay as they are.'
          : 'SpotiQueue backs up the database, builds the update and restarts. Queues are unavailable for a short time.'}
        confirmLabel={testUpdate ? 'Install test update' : 'Update'}
        busy={busy === 'update'}
        onConfirm={triggerUpdate}
        onClose={() => setConfirmUpdate(false)}
      />
    </div>
  )
}
