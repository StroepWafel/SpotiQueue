import { useState } from 'react'
import { Link } from 'react-router-dom'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin from '@/lib/useCompleteLogin'

export default function TotpLoginPage() {
  usePageTitle('2FA')
  const completeLogin = useCompleteLogin()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const fields = useFieldErrors()

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ code: code.trim() ? '' : 'Enter your authentication code.' })) return
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/login/totp', { code: code.trim() })
      await completeLogin(data)
    } catch (err) {
      const message = apiError(err, err.message || 'Invalid code.')
      if (err.response?.status === 401) fields.fail({ code: message })
      else setError(message)
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Two-factor authentication"
      description="Enter the 6-digit code from your authenticator app, or a backup code."
      footer={<Link to="/login" className="auth-link">Back to sign in</Link>}
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          variant="ink"
          label="Authentication code"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\s/g, '')); fields.clear('code') }}
          error={fields.errors.code}
          attempt={fields.attempt}
          inputClassName="tracking-widest"
        />
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Verifying…' : 'Verify code'}
        </button>
      </form>
    </AuthLayout>
  )
}
