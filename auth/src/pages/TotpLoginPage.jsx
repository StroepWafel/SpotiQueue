import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { apiError } from '@/lib/api'
import AuthLayout from '@/components/AuthLayout'
import Field, { useFieldErrors } from '@/components/Field'
import Notice from '@/components/Notice'
import usePageTitle from '@/lib/usePageTitle'
import useCompleteLogin, { useCancelLogin, useLoginPath } from '@/lib/useCompleteLogin'
import { useSession } from '@/lib/session'
import { clearTotpChallenge, readTotpChallenge, storeTotpChallenge } from '@/lib/totpChallenge'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default function TotpLoginPage() {
  usePageTitle('2FA')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { refresh } = useSession()
  const completeLogin = useCompleteLogin()
  const cancelLogin = useCancelLogin()
  const loginPath = useLoginPath()
  const fromQuery = (params.get('totpChallenge') || '').trim()
  const [checking, setChecking] = useState(true)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const fields = useFieldErrors()

  useEffect(() => {
    let cancelled = false
    if (fromQuery) storeTotpChallenge(fromQuery)
    const stored = fromQuery || readTotpChallenge()
    ;(async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let data = null
        try {
          data = await refresh()
        } catch {
          /* fall back to the stored token */
        }
        if (cancelled || data?.authenticated) return
        if (data?.totpChallenge) storeTotpChallenge(data.totpChallenge)
        if (data?.pendingTotp || stored) {
          setChecking(false)
          return
        }
        if (!data) break
        if (attempt < 2) await sleep(250)
      }
      if (!cancelled) navigate(loginPath('/login'), { replace: true })
    })()
    return () => { cancelled = true }
  }, [fromQuery, refresh, navigate, loginPath])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (fields.fail({ code: code.trim() ? '' : 'Enter your authentication code.' })) return
    const totpChallenge = readTotpChallenge() || fromQuery
    if (!totpChallenge) {
      setError('Sign-in session lost. Go back and sign in again.')
      return
    }
    setLoading(true)
    try {
      const { data } = await api.post('/api/platform/login/totp', { code: code.trim(), totpChallenge })
      clearTotpChallenge()
      await completeLogin(data)
    } catch (err) {
      const status = err.response?.status
      if (err.response?.data?.code === 'challenge_expired') {
        await cancelLogin(status === 429 ? 'too_many_attempts' : 'challenge_expired')
        return
      }
      const message = apiError(err, err.message || 'Invalid code.')
      if (status === 401) fields.fail({ code: message })
      else setError(message)
      setLoading(false)
    }
  }

  if (checking) {
    return <AuthLayout title="Two-factor authentication"><p role="status" className="text-sm text-fg/60">Checking your session…</p></AuthLayout>
  }

  return (
    <AuthLayout
      title="Two-factor authentication"
      description="Enter the 6-digit code from your authenticator app, or a backup code."
      footer={<button type="button" onClick={() => cancelLogin()} className="auth-link">Back to sign in</button>}
    >
      <Notice variant="ink" className="mb-4">{error}</Notice>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          variant="ink"
          label="Authentication code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\s/g, '')); fields.clear('code') }}
          error={fields.errors.code}
          attempt={fields.attempt}
          inputClassName="tracking-widest"
        />
        <button type="submit" disabled={loading} className="btn-auth">
          {loading ? 'Verifying…' : 'Continue'}
        </button>
      </form>
    </AuthLayout>
  )
}
