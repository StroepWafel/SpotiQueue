import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api, { apiError, getInstanceAdminUrl, getInstanceQueueUrl } from '@/lib/api'
import { spotifyConnectTarget } from '@/lib/spotifyConnect'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import { useLogout } from '@/components/ProductHeader'

function slugify(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
}

function slugError(slug) {
  if (!slug) return 'Choose a queue URL id.'
  if (slug.length < 3) return 'Use at least 3 characters.'
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return 'Start and end with a letter or number.'
  return ''
}

export default function CreateQueuePage() {
  usePageTitle('Create queue')
  const { refresh } = useSession()
  const logout = useLogout()
  const [displayName, setDisplayName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [creds, setCreds] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [created, setCreated] = useState(null)
  const fields = useFieldErrors()

  useEffect(() => {
    api.get('/api/platform/account/spotify/credentials').then(({ data }) => setCreds(data)).catch(() => {})
  }, [])

  const missingCreds = creds && creds.requireByo !== false && !creds.has_client_credentials

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ slug: slugError(slug) })) return
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/instances', { slug, displayName: displayName.trim() })
      setCreated(data.instance)
      refresh().catch(() => {})
    } catch (err) {
      const code = err.response?.data?.code
      const message = apiError(err, 'Could not create this queue.')
      if (code === 'invalid_slug' || code === 'slug_taken') fields.fail({ slug: message })
      else setError(message)
    } finally {
      setLoading(false)
    }
  }

  const connect = async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get(`/api/platform/instances/${created.slug}/spotify/authorize`)
      window.location.href = spotifyConnectTarget(data, created.slug)
    } catch (err) {
      setError(apiError(err, 'Could not start Spotify sign-in.'))
      setLoading(false)
    }
  }

  if (created) {
    return (
      <AuthLayout
        brandSize="sm"
        title={`${created.display_name} is ready`}
        description={<>Guests join at <code className="text-fg/80">/{created.slug}</code>. Connect the Spotify account that will play music.</>}
        footer={<Link to="/dashboard" className="auth-link">Back to dashboard</Link>}
      >
        <Notice variant="ink" className="mb-4">{error}</Notice>
        <div className="space-y-3">
          {missingCreds ? (
            <Link to="/settings?p=spotify" data-press className="btn-auth block text-center">Add Spotify credentials</Link>
          ) : (
            <button type="button" onClick={connect} disabled={loading} className="btn-auth">
              {loading ? 'Opening Spotify…' : 'Connect Spotify'}
            </button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <a href={getInstanceAdminUrl(created.slug)} data-press className="rounded-lg border border-fg/15 bg-fg/5 py-3 text-center text-sm font-medium text-fg hover:bg-fg/10">
              Open admin
            </a>
            <a href={getInstanceQueueUrl(created.slug)} data-press className="rounded-lg border border-fg/15 bg-fg/5 py-3 text-center text-sm font-medium text-fg hover:bg-fg/10">
              Open guest page
            </a>
          </div>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      brandSize="sm"
      title="Create a queue"
      description={<>Name your room and choose the URL guests will use, like <code className="whitespace-nowrap text-fg/80">/friday-party</code>.</>}
      footer={
        <span className="flex items-center justify-center gap-4">
          <Link to="/dashboard" className="hover:text-fg">Back to dashboard</Link>
          <span className="text-fg/20" aria-hidden>·</span>
          <button type="button" className="hover:text-fg" onClick={logout.request}>Log out</button>
        </span>
      }
    >
      {missingCreds ? (
        <Notice variant="ink" tone="warning" className="mb-4">
          <p className="font-medium">Spotify app credentials are not set yet.</p>
          <p className="mt-1">You can create the queue now and add them before connecting Spotify.</p>
          <Link to="/settings?p=spotify" className="auth-link mt-2 inline-block">Open Spotify settings</Link>
        </Notice>
      ) : null}
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          variant="ink"
          label="Display name"
          placeholder="Friday house party"
          value={displayName}
          maxLength={80}
          hint="Optional. You can rename it later."
          onChange={(e) => {
            setDisplayName(e.target.value)
            if (!slugTouched) {
              setSlug(slugify(e.target.value))
              fields.clear('slug')
            }
          }}
        />
        <Field
          variant="ink"
          label="Queue URL id"
          prefix="/"
          placeholder="friday-party"
          value={slug}
          maxLength={32}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          hint="3 to 32 lowercase letters, numbers, or hyphens. This cannot be changed later."
          onChange={(e) => {
            setSlugTouched(true)
            setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
            fields.clear('slug')
          }}
          error={fields.errors.slug}
          attempt={fields.attempt}
        />
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Creating…' : 'Create queue'}
        </button>
      </form>
      {logout.dialog}
    </AuthLayout>
  )
}
