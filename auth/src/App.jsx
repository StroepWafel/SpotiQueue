import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { safeAdminReturn, safeNext, useSession } from '@/lib/session'
import AuthBrand from '@/components/AuthBrand'
import LoginPage from '@/pages/LoginPage'
import CreateAdminPage from '@/pages/CreateAdminPage'
import TotpLoginPage from '@/pages/TotpLoginPage'
import WebAuthnLoginPage from '@/pages/WebAuthnLoginPage'
import ForgotPasswordPage from '@/pages/ForgotPasswordPage'
import ResetPasswordPage from '@/pages/ResetPasswordPage'
import DashboardPage from '@/pages/DashboardPage'
import CreateQueuePage from '@/pages/CreateQueuePage'
import AccountSettingsPage from '@/pages/AccountSettingsPage'
import UpdatesPage from '@/pages/UpdatesPage'

function homeFor(session) {
  if (session.authenticated) return '/dashboard'
  return session.bootstrapAllowed ? '/setup' : '/login'
}

function RequireAuth({ children }) {
  const { session } = useSession()
  const location = useLocation()
  if (session.authenticated) return children
  if (session.bootstrapAllowed) return <Navigate to="/setup" replace />
  const next = `${location.pathname}${location.search}`
  return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
}

function ExternalRedirect({ to }) {
  useEffect(() => { window.location.replace(to) }, [to])
  return null
}

function GuestOnly({ children, signedInTo }) {
  const { session } = useSession()
  const location = useLocation()
  if (session.authenticated) {
    const params = new URLSearchParams(location.search)
    const admin = safeAdminReturn(params.get('admin'))
    if (admin) return <ExternalRedirect to={admin} />
    return <Navigate to={signedInTo || safeNext(params.get('next'))} replace />
  }
  if (session.bootstrapAllowed) return <Navigate to="/setup" replace />
  return children
}

function SetupOnly({ children }) {
  const { session } = useSession()
  if (session.authenticated || !session.bootstrapAllowed) return <Navigate to={homeFor(session)} replace />
  return children
}

function RootRedirect() {
  const { session } = useSession()
  const { search } = useLocation()
  return <Navigate to={`${homeFor(session)}${search}`} replace />
}

export default function App() {
  const { session, loadError, refresh } = useSession()

  if (!session) {
    return (
      <main className="auth-shell auth-center">
        <div className="w-full max-w-md panel-enter">
          <AuthBrand className="mb-3" />
          {loadError ? (
            <>
              <p role="alert" className="mb-4 text-sm text-red-200">{loadError}</p>
              <button type="button" className="btn-auth" onClick={() => refresh().catch(() => {})}>
                Try again
              </button>
            </>
          ) : (
            <p className="text-sm text-fg/60">Checking your session…</p>
          )}
        </div>
      </main>
    )
  }

  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/setup" element={<SetupOnly><CreateAdminPage /></SetupOnly>} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/login/totp" element={<GuestOnly><TotpLoginPage /></GuestOnly>} />
      <Route path="/login/security-key" element={<GuestOnly><WebAuthnLoginPage /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly signedInTo="/settings?p=security&s=password"><ForgotPasswordPage /></GuestOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/dashboard" element={<RequireAuth><DashboardPage /></RequireAuth>} />
      <Route path="/create" element={<RequireAuth><CreateQueuePage /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><AccountSettingsPage /></RequireAuth>} />
      <Route path="/security" element={<Navigate to="/settings?p=security" replace />} />
      <Route path="/updates" element={<RequireAuth><UpdatesPage /></RequireAuth>} />
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  )
}
