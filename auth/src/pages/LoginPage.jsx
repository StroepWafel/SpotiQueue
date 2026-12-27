import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Github } from 'lucide-react'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import GoogleIcon from '@/components/GoogleIcon'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin from '@/lib/useCompleteLogin'
import { useSession } from '@/lib/session'
import { emailError } from '@/lib/password'

const ERROR_COPY = {
  google_auth_failed: 'Google sign-in failed. Try again.',
  github_auth_failed: 'GitHub sign-in failed. Try again.',
  no_account: 'That sign-in does not match the admin account on this install.'
}

export default function LoginPage() {
  usePageTitle('Sign in')
  const [params] = useSearchParams()
  const { config } = useSession()
  const completeLogin = useCompleteLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState(() => (params.get('error') ? ERROR_COPY[params.get('error')] || 'Authentication failed. Try again.' : ''))
  const [loading, setLoading] = useState(false)
  const [oauthBusy, setOauthBusy] = useState(null)
  const fields = useFieldErrors()
  const oauth = config.oauth || {}

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ email: emailError(email), password: password ? '' : 'Enter your password.' })) return
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/login/email', { email: email.trim(), password, remember })
      await completeLogin(data)
    } catch (err) {
      const message = apiError(err, err.message || 'Sign-in failed.')
      if (err.response?.status === 401) fields.fail({ password: message })
      else setError(message)
      setLoading(false)
    }
  }

  const startOAuth = async (provider) => {
    if (oauthBusy) return
    setError('')
    setOauthBusy(provider)
    try {
      const { data } = await api.get(`/api/platform/${provider}/login`, { params: { remember: remember ? '1' : '0' } })
      if (!data?.authUrl) throw new Error('Could not start sign-in.')
      window.location.href = data.authUrl
    } catch (err) {
      setError(apiError(err, 'Could not start sign-in.'))
      setOauthBusy(null)
    }
  }

  return (
    <AuthLayout title="Sign in">
      <Notice variant="ink" className="mb-4">{error}</Notice>

      {oauth.google || oauth.github ? (
        <>
          <div className="mb-4 space-y-3">
            {oauth.google ? (
              <button
                type="button"
                onClick={() => startOAuth('google')}
                disabled={!!oauthBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white py-3 font-medium text-ink hover:bg-neutral-100 disabled:opacity-60"
              >
                <GoogleIcon />
                {oauthBusy === 'google' ? 'Starting Google…' : 'Continue with Google'}
              </button>
            ) : null}
            {oauth.github ? (
              <button
                type="button"
                onClick={() => startOAuth('github')}
                disabled={!!oauthBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-fg/15 bg-fg/5 py-3 font-medium text-fg hover:bg-fg/10 disabled:opacity-60"
              >
                <Github className="h-5 w-5" aria-hidden />
                {oauthBusy === 'github' ? 'Starting GitHub…' : 'Continue with GitHub'}
              </button>
            ) : null}
          </div>
          <div className="my-6 flex items-center gap-3 text-sm text-fg/50" role="separator">
            <div className="h-px flex-1 bg-fg/10" />
            <span className="shrink-0 leading-none">or email</span>
            <div className="h-px flex-1 bg-fg/10" />
          </div>
        </>
      ) : null}

      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          variant="ink"
          label="Email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => { setEmail(e.target.value); fields.clear('email') }}
          error={fields.errors.email}
          attempt={fields.attempt}
        />
        <Field
          variant="ink"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); fields.clear('password') }}
          error={fields.errors.password}
          attempt={fields.attempt}
          labelAside={<Link to="/forgot-password" className="auth-link text-sm">Forgot password?</Link>}
        />
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-fg/65 sm:min-h-0">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded accent-brand"
          />
          Remember this device for {config.rememberDays || 30} days
        </label>
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  )
}
