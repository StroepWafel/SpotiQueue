import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import { emailError } from '@/lib/password'

export default function ForgotPasswordPage() {
  usePageTitle('Forgot password')
  const navigate = useNavigate()
  const { config } = useSession()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const fields = useFieldErrors()
  const viaEmail = config.resetDelivery === 'email'

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ email: emailError(email) })) return
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/password/forgot', { email: email.trim() })
      if (data.delivery === 'log') {
        navigate('/reset-password', { state: { email: email.trim() } })
        return
      }
      setSent(true)
    } catch (err) {
      setError(apiError(err, 'Could not start password reset.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Forgot password"
      description={
        sent
          ? 'Check your email for the next step.'
          : viaEmail
            ? 'We will email a reset link if that address matches your account.'
            : 'Email is not set up on this install. SpotiQueue will print a one-time reset code to the server logs.'
      }
      footer={<Link to="/login" className="auth-link">Back to sign in</Link>}
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      {sent ? (
        <Notice variant="ink" tone="success">If an account exists for that email, a reset link is on its way.</Notice>
      ) : (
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
          <button type="submit" disabled={loading} className="btn-auth">
            {loading ? 'Sending…' : viaEmail ? 'Email reset link' : 'Create reset code'}
          </button>
        </form>
      )}
    </AuthLayout>
  )
}
