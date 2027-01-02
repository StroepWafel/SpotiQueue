import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import api, { apiError, apiField } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import { MIN_PASSWORD_LENGTH, confirmError, emailError, passwordError } from '@/lib/password'

export default function ResetPasswordPage() {
  usePageTitle('Reset password')
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const { refresh } = useSession()
  const token = params.get('token') || ''
  const [email, setEmail] = useState(location.state?.email || '')
  const [logCode, setLogCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [requiresTotp, setRequiresTotp] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const fields = useFieldErrors()

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const invalid = fields.fail({
      email: token ? '' : emailError(email),
      logCode: token || /^\d{6}$/.test(logCode) ? '' : 'Enter the 6-digit code from the server logs.',
      password: passwordError(password),
      confirm: confirmError(password, confirm),
      totpCode: requiresTotp && !totpCode.trim() ? 'Enter your authenticator or backup code.' : ''
    })
    if (invalid) return
    setLoading(true)
    try {
      await api.post('/api/platform/password/reset', {
        ...(token ? { token } : { email: email.trim(), logCode }),
        password,
        totpCode: totpCode.trim() || undefined
      })
      setDone(true)
      refresh().catch(() => {})
    } catch (err) {
      const message = apiError(err, 'Could not reset password.')
      const field = apiField(err)
      if (err.response?.data?.requiresTotp) {
        setRequiresTotp(true)
        fields.fail({ totpCode: message })
      } else if (field) fields.fail({ [field]: message })
      else setError(message)
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <AuthLayout title="Password updated" description="Sign in with your new password. Other sessions were signed out.">
        <button type="button" onClick={() => navigate('/login', { replace: true })} className="btn-auth">
          Sign in
        </button>
      </AuthLayout>
    )
  }

  const bind = (name, value, setter) => ({
    variant: 'ink',
    value,
    onChange: (e) => { setter(e.target.value); fields.clear(name) },
    error: fields.errors[name],
    attempt: fields.attempt
  })

  return (
    <AuthLayout
      title="Set a new password"
      description={
        token
          ? 'Choose a new password for your account.'
          : 'If that email matches your account, a 6-digit code was printed to the server logs. It expires in 2 minutes.'
      }
      footer={
        <span className="inline-flex flex-wrap justify-center gap-4">
          {!token ? <Link to="/forgot-password" className="auth-link">Get a new code</Link> : null}
          <Link to="/login" className="auth-link">Back to sign in</Link>
        </span>
      }
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {!token ? (
          <>
            <Field label="Email" type="email" autoComplete="username" {...bind('email', email, setEmail)} />
            <Field
              label="Reset code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              inputClassName="tracking-widest"
              {...bind('logCode', logCode, (v) => setLogCode(v.replace(/\D/g, '')))}
            />
          </>
        ) : null}
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters`}
          {...bind('password', password, setPassword)}
        />
        <Field label="Confirm new password" type="password" autoComplete="new-password" {...bind('confirm', confirm, setConfirm)} />
        {requiresTotp ? (
          <Field label="Authenticator or backup code" autoComplete="one-time-code" {...bind('totpCode', totpCode, setTotpCode)} />
        ) : null}
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Saving…' : 'Reset password'}
        </button>
      </form>
    </AuthLayout>
  )
}
