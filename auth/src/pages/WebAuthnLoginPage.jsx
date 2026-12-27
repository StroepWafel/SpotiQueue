import { useState } from 'react'
import { Link } from 'react-router-dom'
import { startAuthentication } from '@simplewebauthn/browser'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin from '@/lib/useCompleteLogin'

export default function WebAuthnLoginPage() {
  usePageTitle('Security key')
  const completeLogin = useCompleteLogin()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const run = async () => {
    setError('')
    setLoading(true)
    try {
      const { data: options } = await api.post('/api/platform/login/webauthn/options', {})
      const credential = await startAuthentication({ optionsJSON: options })
      const { data } = await api.post('/api/platform/login/webauthn/verify', { credential })
      await completeLogin(data)
    } catch (err) {
      setError(
        err?.name === 'NotAllowedError'
          ? 'Security key prompt was cancelled or timed out.'
          : apiError(err, err.message || 'Security key verification failed.')
      )
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Security key"
      description="Use your security key or device passkey to finish signing in."
      footer={<Link to="/login" className="auth-link">Back to sign in</Link>}
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <button type="button" onClick={run} disabled={loading} className="btn-auth">
        {loading ? 'Waiting for key…' : 'Use security key'}
      </button>
    </AuthLayout>
  )
}
