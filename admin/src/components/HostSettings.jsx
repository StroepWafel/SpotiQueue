import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

const INTEGRATIONS = [
  { key: 'spotify', label: 'Spotify app credentials', panel: 'spotify' },
  { key: 'google', label: 'Google sign-in', panel: 'oauth' },
  { key: 'github', label: 'GitHub sign-in', panel: 'oauth' },
  { key: 'smtp', label: 'Email (SMTP)', panel: 'email' }
]

function Field({ id, label, help, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium">{label}</label>
      {children}
      {error
        ? <p id={`${id}-note`} role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>
        : help ? <p id={`${id}-note`} className="mt-2 break-words text-xs text-muted-foreground">{help}</p> : null}
    </div>
  )
}

function Row({ label, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-3 last:border-0">
      <dt className="text-sm">{label}</dt>
      <dd className="min-w-0 break-all text-sm text-muted-foreground">{children}</dd>
    </div>
  )
}

export default function HostSettings() {
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState({})
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const load = async () => {
    setLoadError('')
    try {
      const res = await axios.get('/api/admin/host')
      setData(res.data)
      setDraft(res.data.settings)
    } catch (e) {
      setLoadError(e.response?.data?.error || 'Could not load host settings.')
    }
  }

  useEffect(() => {
    if (!isDemoMode) load()
  }, [])

  if (isDemoMode) {
    return (
      <Card>
        <CardContent className="pt-6">
          <h2 className="mb-2 text-lg font-semibold">Host settings</h2>
          <p className="text-sm text-muted-foreground">Host settings are disabled in demo mode. Deploy your own install to configure them.</p>
        </CardContent>
      </Card>
    )
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          {loadError ? (
            <div className="space-y-4">
              <p role="alert">{loadError}</p>
              <Button variant="outline" onClick={load}>Try again</Button>
            </div>
          ) : 'Loading host settings...'}
        </CardContent>
      </Card>
    )
  }

  const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== data.settings[key]))
  const dirty = Object.keys(changes).length > 0

  const save = async (e) => {
    e.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await axios.put('/api/admin/host', changes)
      setData(res.data)
      setDraft(res.data.settings)
      setSaved(true)
    } catch (err) {
      setError({ field: err.response?.data?.field, message: err.response?.data?.error || 'Could not save host settings.' })
    } finally {
      setSaving(false)
    }
  }

  const fieldError = (key) => (error?.field === key ? error.message : '')
  const bind = (key) => ({
    id: key,
    value: draft[key] ?? '',
    'aria-invalid': !!fieldError(key),
    'aria-describedby': `${key}-note`,
    className: fieldError(key) ? 'admin-shake border-red-500' : undefined,
    onChange: (e) => {
      const value = e.target.value
      setDraft((prev) => ({ ...prev, [key]: value }))
      setSaved(false)
      setError(null)
    }
  })

  const rt = data.runtime
  const present = (value) => (value ? 'Set' : 'Missing')
  const runtimeRows = [
    ['PUBLIC_ORIGIN', rt.publicOrigin],
    ['PORT', rt.port],
    ['NODE_ENV', rt.nodeEnv],
    ['DATABASE_URL', present(rt.databaseConfigured)],
    ['SESSION_SECRET', present(rt.sessionSecretConfigured)],
    ['ENCRYPTION_KEY', present(rt.encryptionKeyConfigured)]
  ]

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold">Host settings</h2>
          <p className="mt-1 text-sm text-muted-foreground">These apply to every queue on this SpotiQueue install and take effect when you save.</p>
          <form noValidate onSubmit={save} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="log_level" label="Log level" help="Password reset codes are always printed." error={fieldError('log_level')}>
                <select
                  {...bind('log_level')}
                  className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:h-9 sm:text-sm"
                >
                  {['debug', 'info', 'warn', 'error'].map((level) => <option key={level} value={level}>{level}</option>)}
                </select>
              </Field>
              <Field id="session_remember_days" label="Remembered device lifetime in days" help="Between 1 and 365 days." error={fieldError('session_remember_days')}>
                <Input inputMode="numeric" {...bind('session_remember_days')} />
              </Field>
            </div>
            <Field
              id="spotify_account_redirect_uri"
              label="Spotify redirect URI override"
              help={`Leave empty to build it from the public origin. Spotify only accepts HTTPS, or HTTP on 127.0.0.1. SpotiQueue currently uses ${data.spotifyRedirectUri}`}
              error={fieldError('spotify_account_redirect_uri')}
            >
              <Input type="url" spellCheck={false} autoComplete="off" {...bind('spotify_account_redirect_uri')} />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={!dirty || saving} className="h-11 sm:h-9">{saving ? 'Saving…' : 'Save host settings'}</Button>
              {saved && <p role="status" className="text-sm text-muted-foreground">Host settings saved.</p>}
              {error && !error.field && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error.message}</p>}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold">Integrations</h2>
          <p className="mb-2 mt-1 text-sm text-muted-foreground">Managed in your account settings.</p>
          <dl>
            {INTEGRATIONS.map(({ key, label, panel }) => (
              <Row key={key} label={label}>
                <span className="mr-3">{data.integrations[key] ? 'Configured' : 'Not set up'}</span>
                <a
                  href={`/account/settings?p=${panel}`}
                  aria-label={`Manage ${label}`}
                  className="inline-flex min-h-11 items-center text-primary underline underline-offset-2 sm:min-h-0"
                >
                  Manage
                </a>
              </Row>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <h2 className="text-lg font-semibold">Startup environment</h2>
          <p className="mb-2 mt-1 text-sm text-muted-foreground">Set in .env or your container. Restart SpotiQueue after changing these.</p>
          <dl>
            {runtimeRows.map(([key, value]) => (
              <Row key={key} label={<code className="font-mono text-xs">{key}</code>}>{value}</Row>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  )
}
