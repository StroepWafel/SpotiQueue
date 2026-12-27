import { useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { safeAdminReturn, safeNext, useSession } from './session'

export function withNext(path, next, admin) {
  if (admin) return `${path}?admin=${encodeURIComponent(admin)}`
  return next ? `${path}?next=${encodeURIComponent(next)}` : path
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
        navigate(withNext('/login/totp', next, admin))
        return
      }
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
