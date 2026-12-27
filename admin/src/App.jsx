import { useState, useEffect, useCallback, useRef } from 'react'
import axios, { authHandlers } from '@/lib/api'
import { Menu, X, Github, LogOut, Settings, ListMusic, LayoutDashboard } from 'lucide-react'
import BrandMark from './components/BrandMark'
import { useDialog } from './components/DialogProvider'
import { ThemeToggle } from './components/theme-toggle'
import AdminLogin from './components/AdminLogin'
import DeviceManagement from './components/DeviceManagement'
import Configuration from './components/Configuration'
import HostSettings from './components/HostSettings'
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
import { readUrlParam, resolveUrlSection, writeUrlParams } from '@shared/urlSection'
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

const TABS = [
  { id: 'live', label: 'Live queue' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'songs', label: 'Song rules' },
  { id: 'allowlist', label: 'Whitelist' },
  { id: 'theme', label: 'Theme' },
  { id: 'qr', label: 'QR code' },
  { id: 'prequeue', label: 'Prequeue' },
  { id: 'devices', label: 'Devices' },
  { id: 'config', label: 'Configuration' },
  { id: 'host', label: 'Host settings' },
  { id: 'stats', label: 'Statistics' },
  { id: 'danger', label: 'Danger zone' }
]
const TAB_IDS = TABS.map((tab) => tab.id)

function App() {
  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'
  const [authReady, setAuthReady] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const { counts: pendingCounts } = useAdminPendingCounts(authReady && authenticated && !isDemoMode)
  const [totpRequired, setTotpRequired] = useState(false)
  const [authError, setAuthError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    return resolveUrlSection(readUrlParam('p'), TAB_IDS, 'live')
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [instanceName, setInstanceName] = useState('')
  const [spotifyConnected, setSpotifyConnected] = useState(null)
  const [instanceMissing, setInstanceMissing] = useState(false)
  const mainRef = useRef(null)
  const dialog = useDialog()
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

  const goToAccountSignIn = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`
    window.location.replace(`/account/login?admin=${encodeURIComponent(returnTo)}`)
  }, [])

  const refreshSession = useCallback(async () => {
    setAuthError('')
    setInstanceMissing(false)
    try {
      const { data } = await axios.get('/api/admin/session')
      if (!isDemoMode && !data.authenticated) {
        if (!data.signedIn) {
          goToAccountSignIn()
          return
        }
        setAuthError('Your account cannot manage this queue.')
      }
      setAuthenticated(!!data.authenticated)
      if (data.instance?.displayName) setInstanceName(data.instance.displayName)
      setTotpRequired(!!data.totpRequired)
    } catch (err) {
      setAuthenticated(false)
      setTotpRequired(false)
      if (!isDemoMode && err.response?.status === 404) setInstanceMissing(true)
      else if (!isDemoMode) setAuthError(err.response?.data?.error || 'Could not reach the SpotiQueue server.')
    }
    setAuthReady(true)
  }, [goToAccountSignIn, isDemoMode])

  useEffect(() => {
    if (!instanceMissing) return undefined
    const previous = document.title
    document.title = 'Queue not found · SpotiQueue'
    return () => {
      document.title = previous
    }
  }, [instanceMissing])

  useEffect(() => {
    refreshSession()
  }, [refreshSession])

  useEffect(() => {
    authHandlers.onUnauthorized = () => {
      if (isDemoMode) setAuthenticated(false)
      else goToAccountSignIn()
    }
    return () => {
      authHandlers.onUnauthorized = null
    }
  }, [goToAccountSignIn, isDemoMode])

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
    if (!isDemoMode) {
      axios.get('/api/admin/client-url')
        .then(({ data }) => { if (!cancelled) setQueueUrl((data?.url || '').trim()) })
        .catch(() => {})
    }
    axios.get('/api/auth/status')
      .then(({ data }) => { if (!cancelled) setSpotifyConnected(!!data?.connected) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [authenticated, activeTab, isDemoMode, settingsVersion])

  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
  }, [activeTab])

  useEffect(() => {
    if (!sidebarOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  const handleLoginSuccess = () => {
    setAuthenticated(true)
    refreshSession()
  }

  const handleLogout = async () => {
    setSidebarOpen(false)
    const confirmed = await dialog.confirm({
      title: 'Log out?',
      body: 'You will need to sign in again to manage this queue.',
      confirmLabel: 'Log out',
      danger: true
    })
    if (!confirmed) return
    setLoggingOut(true)
    try {
      await axios.post('/api/admin/logout')
    } catch {
      /* ignore */
    }
    if (!isDemoMode) {
      window.location.replace('/account/login')
      return
    }
    setLoggingOut(false)
    setAuthenticated(false)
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
    return <div key={`${id}-${settingsVersion}`} className={active ? 'w-full' : 'hidden'} hidden={!active}>{node}</div>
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
          <a href="/account/dashboard" onClick={guardedHref('/account/dashboard')} className={footerLink}>
            <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden />
            Dashboard
          </a>
          <a href="/account/settings" onClick={guardedHref('/account/settings')} className={footerLink}>
            <Settings className="h-4 w-4 shrink-0" aria-hidden />
            System settings
          </a>
        </>
      )}
      <div className="border-t border-border/80 pt-2">
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 md:min-h-0"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden />
          {loggingOut ? 'Signing out…' : 'Log out'}
        </button>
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
      <span className="shrink-0 font-display text-sm font-semibold tracking-tight text-primary max-sm:sr-only">SpotiQueue</span>
    </>
  )

  return (
    <div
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
            <a href="/account/dashboard" title="SpotiQueue dashboard" aria-label="SpotiQueue dashboard" className="flex min-w-0 items-center gap-2.5 rounded-md">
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
            <a href="/account/dashboard" data-press className={cn(buttonVariants(), 'mt-2')}>Go to dashboard</a>
          </main>
        </>
      ) : !authenticated && !isDemoMode ? (
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="w-full max-w-md space-y-6 text-center">
            <div className="flex items-center justify-center gap-3">
              <BrandMark size="hero" />
              <span className="font-display text-3xl font-bold tracking-tight text-primary">SpotiQueue</span>
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">Queue admin</h1>
              <p role="alert" className="text-sm text-muted-foreground">{authError || 'Could not open this queue.'}</p>
            </div>
            <div className="flex flex-col gap-2">
              <a href="/account/dashboard" className={cn(buttonVariants(), 'w-full')}>Go to dashboard</a>
              <Button type="button" variant="outline" className="w-full" onClick={() => { setAuthReady(false); refreshSession() }}>Try again</Button>
            </div>
          </div>
        </div>
      ) : !authenticated ? (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-y-contain scroll-pb-8 [-webkit-overflow-scrolling:touch]">
          {isDemoMode && (
            <div className="bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3 shrink-0">
              Demo mode. The admin password is <strong>demo</strong> and data is stored locally in your browser.
            </div>
          )}
          <AdminLogin totpRequired={totpRequired} onSuccess={handleLoginSuccess} />
        </div>
      ) : (
        <>
          {isDemoMode && (
            <div className="relative bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3 shrink-0">
              Demo mode. The guest UI uses browser storage and the admin password is <strong>demo</strong>.{' '}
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
                  <a href="/account/dashboard" onClick={guardedHref('/account/dashboard')} title="SpotiQueue dashboard" aria-label="SpotiQueue dashboard" className="flex shrink-0 items-center gap-2.5 rounded-md">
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
                    'hidden rounded-full border px-2 py-0.5 text-xs font-medium lg:inline',
                    spotifyConnected
                      ? 'border-primary/30 bg-primary/10 text-primary'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200'
                  )}
                  title="Spotify account for this queue"
                >
                  {spotifyConnected ? 'Spotify connected' : 'Spotify not connected'}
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
              {keptPanel('theme', <Theming active={activeTab === 'theme'} />)}
              {keptPanel('config', (
                <Configuration
                  ref={configRef}
                  active={activeTab === 'config'}
                  onDirtyChange={setConfigDirty}
                  onIdentityChange={setInstanceName}
                />
              ))}
              <div key={activeTab} className="panel-enter w-full">
                {activeTab === 'live' && <LiveQueue />}
                {activeTab === 'spotify' && <SpotifyConnect onStatusChange={setSpotifyConnected} />}
                {activeTab === 'songs' && <SongLists />}
                {activeTab === 'allowlist' && <GuestAllowlist />}
                {activeTab === 'qr' && <QrCode onUrlChange={isDemoMode ? undefined : setQueueUrl} />}
                {activeTab === 'prequeue' && <PrequeueManagement />}
                {activeTab === 'devices' && <DeviceManagement />}
                {activeTab === 'host' && <HostSettings />}
                {activeTab === 'stats' && <Stats />}
                {activeTab === 'danger' && <DangerZone onSettingsReset={() => setSettingsVersion((v) => v + 1)} />}
              </div>
            </main>
          </div>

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
