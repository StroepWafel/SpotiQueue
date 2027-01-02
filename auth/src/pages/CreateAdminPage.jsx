import { useState } from 'react'
import api, { apiError, apiField } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin from '@/lib/useCompleteLogin'
import { useSession } from '@/lib/session'
import { MIN_PASSWORD_LENGTH, confirmError, emailError, passwordError } from '@/lib/password'

export default function CreateAdminPage() {
  usePageTitle('Create admin account')
  const completeLogin = useCompleteLogin()
  const { refresh } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const fields = useFieldErrors()
  const longEnough = password.length >= MIN_PASSWORD_LENGTH

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ email: emailError(email), password: passwordError(password), confirmPassword: confirmError(password, confirm) })) {
      return
    }
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/bootstrap', { email: email.trim(), password, confirmPassword: confirm })
      await completeLogin(data)
    } catch (err) {
      if (err.response?.data?.code === 'account_exists') {
        await refresh().catch(() => {})
        return
      }
      const field = apiField(err)
      const message = apiError(err, err.message || 'Could not create the admin account.')
      if (field) fields.fail({ [field]: message })
      else setError(message)
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Create your admin account"
      description="This is the only account for this SpotiQueue install. You will use it to create and manage your queues."
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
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
          autoComplete="new-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); fields.clear('password') }}
          error={fields.errors.password}
          attempt={fields.attempt}
          hint={
            <span className={longEnough ? 'text-brand' : undefined}>
              {longEnough ? '✓' : '○'} At least {MIN_PASSWORD_LENGTH} characters
            </span>
          }
        />
        <Field
          variant="ink"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => { setConfirm(e.target.value); fields.clear('confirmPassword') }}
          error={fields.errors.confirmPassword}
          attempt={fields.attempt}
        />
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Creating account…' : 'Create admin account'}
        </button>
      </form>
    </AuthLayout>
  )
}
