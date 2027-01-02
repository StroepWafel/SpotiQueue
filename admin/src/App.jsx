import { useState, useEffect, useCallback, useRef } from 'react'
import axios, { authHandlers, getAccountUrl, getDashboardUrl, getLoginUrl } from '@/lib/api'
import { Menu, X, Github, LogOut, Settings, ListMusic, LayoutDashboard } from 'lucide-react'
import BrandMark from './components/BrandMark'
import AdminGateBrand from './components/AdminGateBrand'
import ConfirmDialog from './components/ConfirmDialog'
import { ThemeToggle } from './components/theme-toggle'
import DeviceManagement from './components/DeviceManagement'
import Configuration from './components/Configuration'
import PrequeueManagement from './components/PrequeueManagement'
import QrCode from './components/QrCode'
import Stats from './components/Stats'
import SpotifyConnect from './components/SpotifyConnect'
import LiveQueue from './components/LiveQueue'
import SongLists from './components/SongLists'
import Theming from './components/Theming'
import DangerZone from './components/DangerZone'
import GuestAllowlist from './components/GuestAllowlist'
import DonationNudge from './components/DonationNudge'
import { Button, buttonVariants } from './components/ui/button'
import { cn } from '@/lib/utils'
import { registerAdminMainScroll } from './lib/adminMainScroll'
import { readUrlParam, writeUrlParams } from '@shared/urlSection'
import { TABS, resolveAdminRoute } from './lib/adminTabs'
import usePageTitle from './lib/usePageTitle'
import useAdminPendingCounts from './lib/useAdminPendingCounts'
import PendingCountBadge from './lib/PendingCountBadge'

/** Sync --vh to real visible height (fixes iOS / Android browser chrome vs 100vh) */
function syncViewportHeight() {
  const h = window.visualViewport?.height ?? window.innerHeight
  document.documentElement.style.setProperty('--vh', `${h}px`)
}

function displaySlug(slug) {
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

function App() {
  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'
  const [authReady, setAuthReady] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const { counts: pendingCounts } = useAdminPendingCounts(authReady && authenticated && !isDemoMode)
  const [authError, setAuthError] = useState('')
  const [notOwner, setNotOwner] = useState(null)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    const route = resolveAdminRoute(readUrlParam('p'), readUrlParam('s'))
    writeUrlParams(route)
    return route.p
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [instanceName, setInstanceName] = useState('')
  const [spotifyConnected, setSpotifyConnected] = useState(null)
  const [instanceMissing, setInstanceMissing] = useState(false)
  const mainRef = useRef(null)
  const slug = axios.defaults.baseURL?.replace(/^\//, '') || ''
  const [queueUrl, setQueueUrl] = useState('')
  const [configDirty, setConfigDirty] = useState(false)
  const [leavePrompt, setLeavePrompt] = useState(null)
  const [leaveBusy, setLeaveBusy] = useState(false)
  const [warmedTabs, setWarmedTabs] = useState(() => new Set([activeTab]))
  const [settingsVersion, setSettingsVersion] = useState(0)
  const configRef = useRef(null)
  const queueHref = isDemoMode ? import.meta.env.BASE_URL.replace(/\/?admin\/?$/, '/') : (queueUrl || `/${slug}`)
  const adminTitle = instanceName || slug || 'Admin'

  useEffect(() => {
    syncViewportHeight()
    window.addEventListener('resize', syncViewportHeight)
    window.visualViewport?.addEventListener('resize', syncViewportHeight)
    window.visualViewport?.addEventListener('scroll', syncViewportHeight)
    return () => {
      window.removeEventListener('resize', syncViewportHeight)
      window.visualViewport?.removeEventListener('resize', syncViewportHeight)
      window.visualViewport?.removeEventListener('scroll', syncViewportHeight)
    }
  }, [])

  const loginHref = () => getLoginUrl(`${window.location.pathname}${window.location.search}`)

  const refreshSession = useCallback(async () => {
    setAuthError('')
    setInstanceMissing(false)
    setNotOwner(null)
    if (isDemoMode) {
      setAuthenticated(true)
      setInstanceName('Demo')
      setAuthReady(true)
      return
    }
    try {
      const { data } = await axios.get('/api/admin/session')
      setAuthenticated(!!data.authenticated)
      if (!data.authenticated && (data.notInstanceOwner || data.signedIn)) {
        setNotOwner({ email: data.user?.email || '' })
      }
      if (data.instance) {
        setInstanceName(data.instance.displayName || '')
        setSpotifyConnected(!!data.instance.spotifyConnected)
      }
    } catch (err) {
      setAuthenticated(false)
      if (err.response?.status === 404) setInstanceMissing(true)
      else setAuthError(err.response?.data?.error || 'Could not reach the SpotiQueue server.')
    }
    setAuthReady(true)
  }, [isDemoMode])

  usePageTitle(instanceMissing ? 'Queue not found' : `Admin - ${instanceName || slug || 'Queue'}`)

  useEffect(() => {
    refreshSession()
  }, [refreshSession])

  useEffect(() => {
    authHandlers.onUnauthorized = () => {
      if (isDemoMode) return
      setAuthenticated(false)
      setConfigDirty(false)
      setLeavePrompt(null)
      setSidebarOpen(false)
    }
    return () => {
      authHandlers.onUnauthorized = null
    }
  }, [isDemoMode])

  useEffect(() => {
    if (!sidebarOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [sidebarOpen])

  useEffect(() => {
    if (!authenticated) return undefined
    let cancelled = false
    if (isDemoMode) {
      axios.get('/api/auth/status')
        .then(({ data }) => { if (!cancelled) setSpotifyConnected(!!data?.connected) })
        .catch(() => {})
    } else {
      axios.get('/api/admin/client-url')
        .then(({ data }) => { if (!cancelled) setQueueUrl((data?.url || '').trim()) })
        .catch(() => {})
    }
    return () => { cancelled = true }
  }, [authenticated, isDemoMode, settingsVersion])

  // Mount the other tabs in the background so switching is instant.
  useEffect(() => {
    if (!authenticated) return undefined
    const others = TABS.map((t) => t.id)
    let i = 0
    let cancelled = false
    let timer
    const idle = typeof requestIdleCallback === 'function'
    const warmNext = () => {
      if (cancelled || i >= others.length) return
      const id = others[i++]
      setWarmedTabs((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
      timer = idle ? requestIdleCallback(warmNext, { timeout: 600 }) : setTimeout(warmNext, 60)
    }
    timer = setTimeout(() => {
      timer = idle ? requestIdleCallback(warmNext, { timeout: 600 }) : setTimeout(warmNext, 60)
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (idle) cancelIdleCallback(timer)
    }
  }, [authenticated])

  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
  }, [activeTab])

  useEffect(() => {
    if (!leavePrompt || leaveBusy) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setLeavePrompt(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [leavePrompt, leaveBusy])

  useEffect(() => {
    if (!sidebarOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await axios.post('/api/admin/logout')
    } catch {
      /* ignore */
    }
    window.location.replace(getLoginUrl())
  }

  const switchAccount = async () => {
    setLoggingOut(true)
    try {
      await axios.post('/api/admin/logout')
    } catch {
      /* ignore */
    }
    window.location.href = loginHref()
  }

  const tabs = TABS

  const requestLeave = (action) => {
    if (activeTab === 'config' && configDirty) {
      setSidebarOpen(false)
      setLeavePrompt({ action })
      return
    }
    action()
  }

  const runLeaveAction = async (mode) => {
    if (!leavePrompt) return
    setLeaveBusy(true)
    try {
      if (mode === 'save') {
        const ok = await configRef.current?.save?.()
        if (!ok) return
      } else {
        configRef.current?.discard?.()
      }
      const { action } = leavePrompt
      setLeavePrompt(null)
      action()
    } finally {
      setLeaveBusy(false)
    }
  }

  const guardedHref = (href) => (e) => {
    if (activeTab !== 'config' || !configDirty) return
    e.preventDefault()
    requestLeave(() => { window.location.href = href })
  }

  const selectTab = (id) => {
    setSidebarOpen(false)
    if (id === activeTab) return
    requestLeave(() => {
      writeUrlParams({ p: id, s: '' })
      setWarmedTabs((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
      setActiveTab(id)
    })
  }

  const keptPanel = (id, node) => {
    if (!warmedTabs.has(id)) return null
    const active = activeTab === id
    const version = id === 'danger' ? 0 : settingsVersion
    return <div key={`${id}-${version}`} className={active ? 'panel-enter w-full' : 'hidden'} hidden={!active} aria-hidden={!active}>{node}</div>
  }

  const pendingCountForTab = (tabId) => {
    if (tabId === 'prequeue') return pendingCounts.prequeue
    if (tabId === 'allowlist') return pendingCounts.guest_whitelist_requests
    if (tabId === 'songs') return pendingCounts.guest_song_requests
    return 0
  }

  const navBtn = (tab) => (
    <button
      type="button"
      key={tab.id}
      onClick={() => selectTab(tab.id)}
      aria-current={activeTab === tab.id ? 'page' : undefined}
      className={cn(
        'relative min-h-[44px] shrink-0 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors touch-manipulation md:min-h-0 md:py-2',
        activeTab === tab.id
          ? 'bg-accent text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
          : tab.id === 'danger'
            ? 'text-destructive/90 hover:bg-destructive/10 hover:text-destructive'
            : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
      )}
    >
      <span className="flex items-center gap-2">
        {pendingCountForTab(tab.id) > 0 && activeTab !== tab.id ? (
          <PendingCountBadge count={pendingCountForTab(tab.id)} aria-label={`${pendingCountForTab(tab.id)} pending`} />
        ) : null}
        <span>{tab.label}</span>
      </span>
    </button>
  )

  const footerLink = 'flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-border/80 px-3 py-2 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:min-h-0'
  const sidebarFooter = (
    <div className="space-y-2">
      {!isDemoMode && (
        <>
          <a href={getDashboardUrl()} onClick={guardedHref(getDashboardUrl())} className={footerLink}>
            <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden />
            Dashboard
          </a>
          <a href={getAccountUrl()} onClick={guardedHref(getAccountUrl())} className={footerLink}>
            <Settings className="h-4 w-4 shrink-0" aria-hidden />
            System settings
          </a>
        </>
      )}
      <div className="border-t border-border/80 pt-2">
        {!isDemoMode && (
        <button
          type="button"
          onClick={() => { setSidebarOpen(false); requestLeave(() => setConfirmLogout(true)) }}
          disabled={loggingOut}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 md:min-h-0"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden />
          {loggingOut ? 'Signing out…' : 'Log out'}
        </button>
        )}
        <a
          href="https://github.com/stroepwafel/spotiqueue"
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground md:min-h-0"
        >
          <Github className="h-3.5 w-3.5 shrink-0" aria-hidden />
          GitHub
        </a>
      </div>
    </div>
  )

  const brand = (
    <>
      <BrandMark size="sm" />
      <span className="shrink-0 font-display text-sm font-semibold tracking-tight text-primary">SpotiQueue</span>
    </>
  )

  return (
    <div
      id="admin-shell"
      className="product-shell fixed left-0 right-0 top-0 z-0 flex min-h-0 flex-col overflow-hidden"
      style={{
        height: 'var(--vh, 100dvh)',
        maxHeight: 'var(--vh, 100dvh)'
      }}
    >
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{ background: 'radial-gradient(ellipse 70% 40% at 0% 0%, hsl(var(--primary) / 0.08), transparent 55%)' }}
      />
      {!authReady ? (
        <div className="relative flex flex-1 items-center justify-center text-muted-foreground">Loading…</div>
      ) : instanceMissing ? (
        <>
          <header className="relative flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-4 py-3 pt-safe pl-safe pr-safe">
            <a href={getDashboardUrl()} title="SpotiQueue dashboard" aria-label="SpotiQueue dashboard" className="flex min-w-0 items-center gap-2.5 rounded-md">
              <BrandMark size="sm" />
              <span className="truncate font-display text-sm font-semibold tracking-tight text-primary">SpotiQueue</span>
            </a>
            <ThemeToggle />
          </header>
          <main className="panel-enter relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
            <p className="font-display text-6xl font-bold text-muted-foreground/40" aria-hidden>404</p>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Queue not found</h1>
            <p className="max-w-sm text-sm text-muted-foreground">
              There is no queue at <span className="break-all font-mono text-foreground">/{displaySlug(slug)}</span>.
            </p>
            <a href={getDashboardUrl()} data-press className={cn(buttonVariants(), 'mt-2')}>Go to dashboard</a>
          </main>
        </>
      ) : !authenticated ? (
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="panel-enter w-full max-w-md space-y-6 text-center">
            <AdminGateBrand />
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Instance admin</h1>
              {notOwner ? (
                <p className="text-sm text-muted-foreground" role="alert">
                  {notOwner.email ? (
                    <>You're signed in as <span className="font-medium text-foreground">{notOwner.email}</span>. This account can't manage this queue.</>
                  ) : "You're signed in, but this account can't manage this queue."}
                </p>
              ) : authError ? (
                <p role="alert" className="text-sm text-muted-foreground">{authError}</p>
              ) : (
                <p className="text-sm text-muted-foreground">Sign in with the SpotiQueue account that owns this queue.</p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              {notOwner ? (
                <>
                  <Button type="button" className="w-full" disabled={loggingOut} onClick={switchAccount}>
                    {loggingOut ? 'Signing out…' : 'Use a different account'}
                  </Button>
                  <a href={getDashboardUrl()} className={cn(buttonVariants({ variant: 'outline' }), 'w-full')}>Go to dashboard</a>
                </>
              ) : (
                <>
                  {authError && (
                    <Button type="button" variant="outline" className="w-full" onClick={() => { setAuthReady(false); refreshSession() }}>Try again</Button>
                  )}
                  <a href={loginHref()} data-press className={cn(buttonVariants(), 'w-full')}>Sign in</a>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {isDemoMode && (
            <div className="relative bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3 shrink-0">
              Demo mode. Changes stay in this browser.{' '}
              <a href={queueHref} className="underline font-medium">
                Open guest app
              </a>
            </div>
          )}
          <DonationNudge />
          <header className="relative z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-4 py-3 pt-safe pl-safe pr-safe">
            <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="-ml-2 inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent active:bg-accent/80 md:hidden touch-manipulation"
                aria-label="Open menu"
                aria-expanded={sidebarOpen}
              >
                <Menu className="h-6 w-6" aria-hidden />
              </button>
              <div className="flex min-w-0 items-center gap-2.5">
                {isDemoMode ? (
                  <div className="flex shrink-0 items-center gap-2.5">{brand}</div>
                ) : (
                  <a href={getDashboardUrl()} onClick={guardedHref(getDashboardUrl())} title="SpotiQueue dashboard" aria-label="SpotiQueue dashboard" className="flex shrink-0 items-center gap-2.5 rounded-md">
                    {brand}
                  </a>
                )}
                <div className="flex min-w-0 items-baseline gap-1.5">
                  <span className="shrink-0 text-sm text-muted-foreground/50" aria-hidden>/</span>
                  <h1 className="truncate font-display text-sm font-semibold text-foreground">{adminTitle}</h1>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              {spotifyConnected != null && (
                <span
                  className={cn(
                    'hidden whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium sm:inline',
                    spotifyConnected
                      ? 'border-primary/30 bg-primary/10 text-primary'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                  )}
                  title="Spotify user account for this queue"
                >
                  {spotifyConnected ? 'Spotify signed in' : 'Spotify not signed in'}
                </span>
              )}
              <a
                href={queueHref}
                onClick={guardedHref(queueHref)}
                title="Open guest queue"
                aria-label="Open guest queue"
                data-press
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-11 min-w-11 gap-1.5 px-3 sm:h-8 sm:min-w-0')}
              >
                <ListMusic className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Queue</span>
              </a>
              <ThemeToggle />
            </div>
          </header>

          {sidebarOpen && (
            <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
              <div className="absolute inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
              <div className="absolute inset-y-0 left-0 flex w-[min(20rem,calc(100vw-2.5rem))] max-w-[min(20rem,85vw)] flex-col border-r border-border bg-background shadow-xl">
                <div className="flex items-center justify-between border-b border-border px-4 py-3 pt-safe">
                  <span className="font-display text-sm font-semibold">Sections</span>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setSidebarOpen(false)}
                    className="inline-flex h-11 min-w-11 items-center justify-center rounded-lg hover:bg-accent touch-manipulation"
                    aria-label="Close menu"
                  >
                    <X className="h-5 w-5" aria-hidden />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
                  <nav className="flex flex-col gap-0.5 p-3" aria-label="Admin sections">
                    {tabs.map(navBtn)}
                  </nav>
                  <div className="border-t border-border p-3 pb-safe">{sidebarFooter}</div>
                </div>
              </div>
            </div>
          )}

          <div className="relative flex min-h-0 flex-1">
            <div className="hidden w-52 min-h-0 shrink-0 flex-col overflow-y-auto border-r border-border/80 p-3 md:flex">
              <nav aria-label="Admin sections" className="min-h-40 flex-1 overflow-y-auto overscroll-y-contain">
                <div className="flex flex-col gap-0.5">{tabs.map(navBtn)}</div>
              </nav>
              <div className="shrink-0 pt-3">{sidebarFooter}</div>
            </div>

            <main ref={(el) => { mainRef.current = el; registerAdminMainScroll(el) }} className={cn(
                'min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 pb-safe sm:p-4 lg:p-5 [-webkit-overflow-scrolling:touch]',
                activeTab === 'config' && configDirty && 'scroll-pb-[calc(9rem+env(safe-area-inset-bottom,0px))] pb-[calc(9rem+env(safe-area-inset-bottom,0px))]'
              )}>
              {keptPanel('spotify', <SpotifyConnect active={activeTab === 'spotify'} onStatusChange={setSpotifyConnected} />)}
              {keptPanel('queue', <LiveQueue active={activeTab === 'queue'} />)}
              {keptPanel('qr', <QrCode onUrlChange={isDemoMode ? undefined : setQueueUrl} />)}
              {keptPanel('prequeue', <PrequeueManagement active={activeTab === 'prequeue'} />)}
              {keptPanel('devices', <DeviceManagement active={activeTab === 'devices'} />)}
              {keptPanel('allowlist', <GuestAllowlist active={activeTab === 'allowlist'} />)}
              {keptPanel('songs', <SongLists active={activeTab === 'songs'} />)}
              {keptPanel('theme', <Theming active={activeTab === 'theme'} />)}
              {keptPanel('config', (
                <Configuration
                  ref={configRef}
                  active={activeTab === 'config'}
                  onDirtyChange={setConfigDirty}
                  onIdentityChange={setInstanceName}
                />
              ))}
              {keptPanel('stats', <Stats active={activeTab === 'stats'} />)}
              {keptPanel('danger', <DangerZone active={activeTab === 'danger'} onSettingsReset={() => setSettingsVersion((v) => v + 1)} />)}
            </main>
          </div>

          <ConfirmDialog
            open={confirmLogout}
            title="Log out?"
            body="You'll need to sign in again to manage this queue."
            confirmLabel="Log out"
            danger
            busy={loggingOut}
            onConfirm={handleLogout}
            onClose={() => setConfirmLogout(false)}
          />

          {leavePrompt && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="unsaved-config-title">
              <div className="absolute inset-0 bg-black/60" onClick={() => !leaveBusy && setLeavePrompt(null)} aria-hidden />
              <div className="relative w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl">
                <h2 id="unsaved-config-title" className="font-display text-lg font-semibold text-foreground">
                  Unsaved changes
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  You have unsaved configuration changes. Save before leaving, or discard them.
                </p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                  <Button type="button" variant="outline" disabled={leaveBusy} onClick={() => setLeavePrompt(null)}>
                    Cancel
                  </Button>
                  <Button type="button" variant="outline" disabled={leaveBusy} onClick={() => runLeaveAction('discard')}>
                    Discard
                  </Button>
                  <Button type="button" disabled={leaveBusy} onClick={() => runLeaveAction('save')}>
                    {leaveBusy ? 'Saving…' : 'Save and continue'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default App
