import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import BrandMark from './BrandMark'
import ConfirmDialog from './ConfirmDialog'
import { DisplayToggles } from './theme-toggle'
import { useSession } from '@/lib/session'
import { useUpdates } from '@/lib/updates'

export const PAGE_SHELL = 'mx-auto w-full max-w-6xl px-4 sm:px-8'

export function useLogout() {
  const { signOut } = useSession()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    setBusy(true)
    try {
      await signOut()
    } catch {
      /* session state is cleared either way */
    }
    navigate('/login', { replace: true })
  }
  const dialog = (
    <ConfirmDialog
      open={open}
      title="Log out?"
      body="You will need to sign in again to access your account."
      confirmLabel="Log out"
      busy={busy}
      onClose={() => !busy && setOpen(false)}
      onConfirm={confirm}
    />
  )
  return { request: () => setOpen(true), busy, dialog }
}

const navClass = ({ isActive }) =>
  `inline-flex min-h-[44px] items-center gap-1.5 sm:min-h-0 ${isActive ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`

export default function ProductHeader({ section }) {
  const logout = useLogout()
  const { status } = useUpdates()
  return (
    <header className="border-b border-border/80">
      <div className={`${PAGE_SHELL} pb-1 pt-3 sm:py-4`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0">
          <Link to="/dashboard" aria-label="SpotiQueue dashboard" className="flex items-center gap-2.5 rounded-md">
            <BrandMark size="md" />
            <div>
              <p className="font-display text-lg font-bold leading-tight tracking-tight text-primary">SpotiQueue</p>
              <p className="text-xs font-medium text-muted-foreground">{section}</p>
            </div>
          </Link>
          <div className="flex items-center gap-1 sm:order-last sm:gap-3">
            <DisplayToggles />
            <button
              type="button"
              onClick={logout.request}
              disabled={logout.busy}
              aria-label="Log out"
              className="inline-flex h-11 min-w-11 items-center justify-center rounded-lg text-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50 sm:h-auto sm:min-w-0 sm:border sm:border-border sm:px-3 sm:py-1.5"
            >
              <LogOut className="h-5 w-5 sm:hidden" aria-hidden />
              <span className="hidden sm:inline">{logout.busy ? 'Signing out…' : 'Log out'}</span>
            </button>
          </div>
          <nav aria-label="Account" className="flex w-full flex-wrap items-center gap-x-5 text-sm sm:ml-auto sm:w-auto sm:gap-x-3">
            <NavLink to="/dashboard" className={navClass}>Queues</NavLink>
            <NavLink to="/updates" className={navClass}>
              Updates
              {status?.hasUnacknowledged ? (
                <span className="inline-flex h-2 w-2 rounded-full bg-primary" aria-label="New updates" />
              ) : null}
            </NavLink>
            <NavLink to="/settings" className={navClass}>System settings</NavLink>
          </nav>
        </div>
      </div>
      {logout.dialog}
    </header>
  )
}
