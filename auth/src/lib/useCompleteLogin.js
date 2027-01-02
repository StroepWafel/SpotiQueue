import { useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api from './api'
import { safeAdminReturn, safeNext, useSession } from './session'
import { clearTotpChallenge, readTotpChallenge, storeTotpChallenge } from './totpChallenge'

export function withNext(path, next, admin, extra = {}) {
  const q = new URLSearchParams()
  if (admin) q.set('admin', admin)
  else if (next) q.set('next', next)
  for (const [key, value] of Object.entries(extra)) if (value) q.set(key, value)
  const qs = q.toString()
  return qs ? `${path}?${qs}` : path
}

/** Build a login step path that keeps the current return target. */
export function useLoginPath() {
  const [params] = useSearchParams()
  const next = params.get('next')
  const admin = safeAdminReturn(params.get('admin'))
  return useCallback((path, extra) => withNext(path, next, admin, extra), [next, admin])
}

/** Abandon a pending second-factor step and go back to the sign-in form. */
export function useCancelLogin() {
  const navigate = useNavigate()
  const loginPath = useLoginPath()
  const { refresh } = useSession()
  return useCallback(async (error) => {
    const totpChallenge = readTotpChallenge() || undefined
    clearTotpChallenge()
    await api.post('/api/platform/login/cancel', { totpChallenge }).catch(() => {})
    await refresh().catch(() => {})
    navigate(loginPath('/login', { error }), { replace: true })
  }, [navigate, loginPath, refresh])
}

/** Route after any successful sign-in step. */
export default function useCompleteLogin() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { refresh } = useSession()
  const next = params.get('next')
  const admin = safeAdminReturn(params.get('admin'))

  return useCallback(
    async (data) => {
      if (data?.requiresTotp) {
        storeTotpChallenge(data.totpChallenge)
        navigate(withNext('/login/totp', next, admin, { totpChallenge: data.totpChallenge }))
        return
      }
      clearTotpChallenge()
      if (data?.requiresWebAuthn) {
        navigate(withNext('/login/security-key', next, admin))
        return
      }
      const session = await refresh()
      if (!session.authenticated) {
        throw new Error('The server accepted your sign-in but the browser did not keep the session cookie.')
      }
      if (admin) {
        window.location.replace(admin)
        return
      }
      navigate(safeNext(next), { replace: true })
    },
    [navigate, next, admin, refresh]
  )
}
