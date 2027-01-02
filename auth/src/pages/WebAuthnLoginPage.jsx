import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { startAuthentication } from '@simplewebauthn/browser'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin, { useCancelLogin, useLoginPath } from '@/lib/useCompleteLogin'
import { useSession } from '@/lib/session'
import { storeTotpChallenge } from '@/lib/totpChallenge'

export default function WebAuthnLoginPage() {
  usePageTitle('Security key')
  const navigate = useNavigate()
  const { refresh } = useSession()
  const completeLogin = useCompleteLogin()
  const cancelLogin = useCancelLogin()
  const loginPath = useLoginPath()
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const started = useRef(false)

  const run = useCallback(async () => {
    setError('')
    setLoading(true)
    try {
      const { data: options } = await api.post('/api/platform/login/webauthn/options', {})
      const credential = await startAuthentication({ optionsJSON: options })
      const { data } = await api.post('/api/platform/login/webauthn/verify', { credential })
      await completeLogin(data)
    } catch (err) {
      if (err.response?.data?.code === 'challenge_expired') {
        await cancelLogin(err.response.status === 429 ? 'too_many_attempts' : 'challenge_expired')
        return
      }
      setError(
        err?.name === 'NotAllowedError'
          ? 'Security key prompt was cancelled or timed out.'
          : apiError(err, err.message || 'Security key verification failed.')
      )
      setLoading(false)
    }
  }, [completeLogin, cancelLogin])

  useEffect(() => {
    let cancelled = false
    refresh().then((data) => {
      if (cancelled || data.authenticated) return
      if (data.pendingTotp) {
        storeTotpChallenge(data.totpChallenge)
        navigate(loginPath('/login/totp', { totpChallenge: data.totpChallenge }), { replace: true })
      } else if (!data.pendingWebAuthn) {
        navigate(loginPath('/login'), { replace: true })
      } else {
        setChecking(false)
      }
    }).catch(() => {
      if (!cancelled) navigate(loginPath('/login'), { replace: true })
    })
    return () => { cancelled = true }
  }, [refresh, navigate, loginPath])

  useEffect(() => {
    if (checking || started.current) return
    started.current = true
    run()
  }, [checking, run])

  if (checking) {
    return <AuthLayout title="Security key"><p role="status" className="text-sm text-fg/60">Checking your session…</p></AuthLayout>
  }

  return (
    <AuthLayout
      title="Security key"
      description="Use your security key or device passkey to finish signing in."
      footer={<button type="button" onClick={() => cancelLogin()} className="auth-link">Back to sign in</button>}
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <button type="button" onClick={run} disabled={loading} className="btn-auth">
        {loading ? 'Waiting for key…' : 'Use security key'}
      </button>
    </AuthLayout>
  )
}
