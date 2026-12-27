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
import ReleaseNoteMarkdown from '@/components/ReleaseNoteMarkdown'
import ProductHeader, { PAGE_SHELL } from '@/components/ProductHeader'

const OPTIONS = [
  { key: 'uiUpdateEnabled', label: 'Show update button', help: 'Allow starting the update script from this page.' },
  { key: 'trackMainEnabled', label: 'Track main branch', help: 'Accept GitHub push webhooks for the main branch.' },
  { key: 'autoUpdateEnabled', label: 'Auto-run update script', help: 'Run the update script when a webhook arrives. Intended for lab hosts.' }
]

export default function UpdatesPage() {
  usePageTitle('Updates')
  const { readOnly } = useSession()
  const { status, error: loadError, loading, load } = useUpdates()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const [settings, setSettings] = useState({})
  const [confirmUpdate, setConfirmUpdate] = useState(false)
  const [webhookSecret, setWebhookSecret] = useState('')

  useEffect(() => {
    if (status?.settings) setSettings(status.settings)
  }, [status])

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

  const acknowledge = (tag) => run(`ack:${tag}`, 'Could not mark this release as read.', async () => {
    await api.post('/api/platform/releases/acknowledge', { tag })
    setMessage(`Marked ${tag} as read.`)
    await load()
  })

  const toggle = (key, value) => {
    setSettings((s) => ({ ...s, [key]: value }))
    run(key, 'Could not save update preferences.', async () => {
      try {
        const { data } = await api.patch('/api/platform/releases/settings', { [key]: value })
        setSettings(data.settings)
        setMessage('Update preferences saved.')
      } catch (err) {
        setSettings((s) => ({ ...s, [key]: !value }))
        throw err
      }
    })
  }

  const saveWebhookSecret = (e) => {
    e.preventDefault()
    if (!webhookSecret.trim()) return
    run('webhook', 'Could not save the webhook secret.', async () => {
      const { data } = await api.patch('/api/platform/releases/settings', { webhookSecret: webhookSecret.trim() })
      setSettings(data.settings)
      setWebhookSecret('')
      setMessage('Webhook secret saved.')
    })
  }

  const triggerUpdate = () => run('update', 'Update script failed to start.', async () => {
    try {
      await api.post('/api/platform/releases/trigger-update', {})
      setMessage('Update script started on the host. Watch your process manager logs.')
    } finally {
      setConfirmUpdate(false)
    }
  })

  const pending = status?.releasesSinceAcknowledged || []
  const repoUrl = status ? `https://github.com/${status.repo}` : ''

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
            <button type="button" onClick={load} disabled={loading} className="btn-secondary shrink-0">
              {loading ? 'Checking…' : 'Check again'}
            </button>
          </div>

          <Notice>{error || loadError}</Notice>
          <Notice tone="success">{message}</Notice>
          {!status && loading ? <p className="text-sm text-muted-foreground">Checking GitHub releases…</p> : null}

          {status ? (
            <>
              <Notice tone="warning">{status.checkError}</Notice>
              <section className="card">
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">Running version</dt>
                    <dd className="mt-1 font-display text-lg font-semibold">v{status.runningVersion}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Latest release</dt>
                    <dd className="mt-1 font-display text-lg font-semibold">{status.latestRelease?.tag || 'None found'}</dd>
                    {status.latestRelease ? (
                      <dd className={`text-xs ${status.updateAvailable ? 'text-primary' : 'text-muted-foreground'}`}>
                        {status.updateAvailable ? 'Newer than this host' : 'Up to date'}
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
              </section>

              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-semibold">Unread release notes</h2>
                  {pending.length > 1 && status.latestRelease ? (
                    <button type="button" disabled={readOnly || !!busy} onClick={() => acknowledge(status.latestRelease.tag)} className="btn-secondary">
                      Mark all as read
                    </button>
                  ) : null}
                </div>
                {pending.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">No new release notes.</p>
                ) : (
                  pending.map((r) => (
                    <article key={r.tag} className="card space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="font-display text-lg font-semibold">{r.name || r.tag}</h3>
                        <span className="text-xs text-muted-foreground">
                          {r.tag}{r.publishedAt ? ` · ${formatDisplayDate(r.publishedAt)}` : ''}
                        </span>
                      </div>
                      {r.body ? <ReleaseNoteMarkdown source={r.body} /> : <p className="text-sm text-muted-foreground">No notes for this release.</p>}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button type="button" disabled={readOnly || !!busy} onClick={() => acknowledge(r.tag)} className="btn-secondary">
                          {busy === `ack:${r.tag}` ? 'Saving…' : `Mark ${r.tag} as read`}
                        </button>
                        {r.htmlUrl ? <a href={r.htmlUrl} className="link text-sm" {...externalLinkProps(r.htmlUrl)}>View on GitHub</a> : null}
                      </div>
                    </article>
                  ))
                )}
              </section>

              <SettingsSection
                title="Host update options"
                description={
                  <>
                    Manual steps are in the{' '}
                    <a href={`${repoUrl}/blob/HEAD/oss-migration/UPDATING.md`} className="link" {...externalLinkProps(repoUrl)}>update guide</a>.
                    Automation needs OSS_UPDATE_SCRIPT on the server.
                  </>
                }
              >
                {OPTIONS.map((o) => (
                  <SettingsRow key={o.key} label={o.label} help={o.help}>
                    <Switch
                      checked={!!settings[o.key]}
                      onCheckedChange={(v) => toggle(o.key, v)}
                      disabled={readOnly || !!busy}
                      aria-label={o.label}
                    />
                  </SettingsRow>
                ))}
                {settings.trackMainEnabled ? (
                  <form onSubmit={saveWebhookSecret} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start">
                    <Field
                      className="flex-1"
                      label="Webhook secret"
                      type="password"
                      autoComplete="new-password"
                      value={webhookSecret}
                      disabled={readOnly}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder={settings.webhookSecretConfigured ? 'Saved. Type to replace.' : ''}
                      hint="Required. Use the same secret on the GitHub webhook for /api/platform/releases/github-webhook."
                    />
                    <button type="submit" disabled={readOnly || !!busy || !webhookSecret.trim()} className="btn-secondary sm:mt-7">
                      {busy === 'webhook' ? 'Saving…' : 'Save secret'}
                    </button>
                  </form>
                ) : null}
                {settings.uiUpdateEnabled ? (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={readOnly || !status.updateScriptConfigured || !!busy}
                      onClick={() => setConfirmUpdate(true)}
                      className="btn-primary"
                    >
                      Run update script
                    </button>
                    {!status.updateScriptConfigured ? (
                      <span className="text-sm text-muted-foreground">Set OSS_UPDATE_SCRIPT on this host to enable it.</span>
                    ) : null}
                  </div>
                ) : null}
              </SettingsSection>
            </>
          ) : null}
        </div>
      </main>
      <ConfirmDialog
        open={confirmUpdate}
        title="Run the update script?"
        body="SpotiQueue may restart while the update runs."
        confirmLabel="Run update"
        busy={busy === 'update'}
        onConfirm={triggerUpdate}
        onClose={() => setConfirmUpdate(false)}
      />
    </div>
  )
}
