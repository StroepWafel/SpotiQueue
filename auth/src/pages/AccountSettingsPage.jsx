import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LayoutDashboard, LogOut, Menu, RefreshCw, X } from 'lucide-react'
import usePageTitle from '@/lib/usePageTitle'
import { useSession } from '@/lib/session'
import BrandMark from '@/components/BrandMark'
import Notice from '@/components/Notice'
import { DisplayToggles } from '@/components/theme-toggle'
import { useLogout } from '@/components/ProductHeader'
import { SETTINGS_TABS, findSettingsTab, normalizeSettingsParams, selectSettingsTab } from '@/lib/settingsTabs'
import { prefetchAccountTabsInBackground } from '@/lib/accountPrefetch'
import SpotifyPanel from './account/SpotifyPanel'
import LinkedServicesPanel from './account/LinkedServicesPanel'
import SecurityPanel from './account/SecurityPanel'
import SessionsPanel from './account/SessionsPanel'
import AccessibilityPanel from './account/AccessibilityPanel'
import OAuthPanel from './account/OAuthPanel'
import EmailPanel from './account/EmailPanel'
import HostPanel from './account/HostPanel'

const PANELS = {
  spotify: SpotifyPanel,
  'linked-services': LinkedServicesPanel,
  security: SecurityPanel,
  sessions: SessionsPanel,
  oauth: OAuthPanel,
  email: EmailPanel,
  host: HostPanel,
  accessibility: AccessibilityPanel
}
const TABS = SETTINGS_TABS

export default function AccountSettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { readOnly, user } = useSession()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const logout = useLogout()
  const active = findSettingsTab(searchParams.get('p'))
  const [mounted, setMounted] = useState(() => new Set([active.id]))
  const mainRef = useRef(null)
  usePageTitle(active.label)

  useLayoutEffect(() => prefetchAccountTabsInBackground(TABS, active.id), [])

  useEffect(() => {
    const next = normalizeSettingsParams(searchParams)
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  useEffect(() => {
    setMounted((prev) => (prev.has(active.id) ? prev : new Set(prev).add(active.id)))
    mainRef.current?.scrollTo(0, 0)
  }, [active.id])

  // Mount the other pages in the background so switching is instant.
  useEffect(() => {
    const others = TABS.map((t) => t.id)
    let i = 0
    let cancelled = false
    let timer
    const idle = typeof requestIdleCallback === 'function'
    const schedule = () => (idle ? requestIdleCallback(warmNext, { timeout: 600 }) : setTimeout(warmNext, 60))
    function warmNext() {
      if (cancelled || i >= others.length) return
      const id = others[i++]
      setMounted((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
      timer = schedule()
    }
    timer = setTimeout(() => { timer = schedule() }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (idle) cancelIdleCallback(timer)
    }
  }, [])

  useEffect(() => {
    if (!sidebarOpen) return undefined
    const onKey = (e) => e.key === 'Escape' && setSidebarOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  const selectTab = (id) => {
    setSidebarOpen(false)
    if (id === active.id) return
    setSearchParams(selectSettingsTab(searchParams, id), { replace: true })
  }

  const navBtn = (tab) => (
    <button
      key={tab.id}
      type="button"
      data-no-press
      onClick={() => selectTab(tab.id)}
      aria-current={active.id === tab.id ? 'page' : undefined}
      className={
        'relative min-h-[44px] rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors touch-manipulation md:min-h-0 md:py-2 ' +
        (active.id === tab.id
          ? 'bg-accent text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')
      }
    >
      {tab.label}
    </button>
  )

  const footer = (
    <div className="space-y-2">
      <Link
        to="/dashboard"
        data-press
        className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border/80 px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground md:min-h-0"
      >
        <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden />
        Dashboard
      </Link>
      <Link
        to="/updates"
        className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground md:min-h-0"
      >
        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
        Updates
      </Link>
      <div className="border-t border-border/80 pt-2">
        <button
          type="button"
          onClick={logout.request}
          disabled={logout.busy}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50 md:min-h-0"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden />
          {logout.busy ? 'Signing out…' : 'Log out'}
        </button>
      </div>
    </div>
  )

  return (
    <div className="product-shell flex h-dvh max-h-dvh flex-col overflow-hidden">
      <header className="relative z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent md:hidden"
            aria-label="Open menu"
            aria-expanded={sidebarOpen}
          >
            <Menu className="h-6 w-6" aria-hidden />
          </button>
          <Link to="/dashboard" aria-label="SpotiQueue dashboard" className="flex min-w-0 items-center gap-2 rounded-md">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold tracking-tight text-primary">SpotiQueue</p>
              <p className="text-xs font-medium text-muted-foreground">System settings</p>
            </div>
          </Link>
        </div>
        <span className="hidden truncate text-sm text-muted-foreground lg:block">{user?.email}</span>
        <DisplayToggles />
      </header>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Settings menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} aria-hidden />
          <div className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col border-r border-border bg-background shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="font-display text-sm font-semibold">Sections</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="inline-flex h-11 min-w-11 items-center justify-center rounded-lg hover:bg-accent"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3" aria-label="Settings sections">
              {TABS.map(navBtn)}
            </nav>
            <div className="shrink-0 border-t border-border p-3">{footer}</div>
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <nav className="hidden w-52 shrink-0 flex-col border-r border-border/80 p-3 md:flex md:min-h-0" aria-label="Settings sections">
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">{TABS.map(navBtn)}</div>
          <div className="mt-auto shrink-0 pt-3">{footer}</div>
        </nav>
        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 sm:p-4 lg:p-5">
          <div className="w-full">
            {readOnly ? <Notice tone="warning" className="mb-6">This account is disabled. Settings are read only.</Notice> : null}
            {TABS.map((tab) => {
              if (!mounted.has(tab.id) && tab.id !== active.id) return null
              const Panel = PANELS[tab.id]
              const shown = tab.id === active.id
              return (
                <div key={tab.id} className={shown ? undefined : 'hidden'} hidden={!shown} aria-hidden={!shown}>
                  <Panel readOnly={readOnly} active={shown} />
                </div>
              )
            })}
          </div>
        </main>
      </div>
      {logout.dialog}
    </div>
  )
}
