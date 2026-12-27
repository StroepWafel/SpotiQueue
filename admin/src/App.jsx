import { useState, useEffect, useCallback } from 'react'
import axios, { authHandlers } from '@/lib/api'
import { Menu, X, Github, LogOut } from 'lucide-react'
import { ThemeToggle } from './components/theme-toggle'
import AdminLogin from './components/AdminLogin'
import DeviceManagement from './components/DeviceManagement'
import BannedTracks from './components/BannedTracks'
import Configuration from './components/Configuration'
import HostSettings from './components/HostSettings'
import PrequeueManagement from './components/PrequeueManagement'
import QrCode from './components/QrCode'
import Stats from './components/Stats'
import SpotifyConnect from './components/SpotifyConnect'
import LiveQueue from './components/LiveQueue'
import SongLists from './components/SongLists'
import QueueTheme from './components/QueueTheme'
import GuestAllowlist from './components/GuestAllowlist'
import ProductTour from './components/ProductTour'
import DonationNudge from './components/DonationNudge'
import { Button, buttonVariants } from './components/ui/button'
import { cn } from '@/lib/utils'

/** Sync --vh to real visible height (fixes iOS / Android browser chrome vs 100vh) */
function syncViewportHeight() {
  const h = window.visualViewport?.height ?? window.innerHeight
  document.documentElement.style.setProperty('--vh', `${h}px`)
}

function App() {
  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'
  const [authReady, setAuthReady] = useState(false)
  const [authenticated, setAuthenticated] = useState(false)
  const [totpRequired, setTotpRequired] = useState(false)
  const [authError, setAuthError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get('p')
    return requested === 'spotify' || requested === 'host' ? requested : 'live'
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)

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
      setTotpRequired(!!data.totpRequired)
    } catch (err) {
      setAuthenticated(false)
      setTotpRequired(false)
      if (!isDemoMode) setAuthError(err.response?.data?.error || 'Could not reach the SpotiQueue server.')
    }
    setAuthReady(true)
  }, [goToAccountSignIn, isDemoMode])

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

  const handleLoginSuccess = () => {
    setAuthenticated(true)
    refreshSession()
  }

  const handleLogout = async () => {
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

  const tabs = [
    { id: 'live', label: 'Live queue' },
    { id: 'spotify', label: 'Spotify' },
    { id: 'songs', label: 'Song lists' },
    { id: 'allowlist', label: 'Allow / block guests' },
    { id: 'theme', label: 'Theme' },
    { id: 'qr', label: 'QR Code' },
    { id: 'prequeue', label: 'Prequeue' },
    { id: 'devices', label: 'Devices' },
    { id: 'banned', label: 'Banned Tracks' },
    { id: 'config', label: 'Configuration' },
    { id: 'host', label: 'Host settings' },
    { id: 'stats', label: 'Statistics' }
  ]

  const activeLabel = tabs.find((t) => t.id === activeTab)?.label ?? ''

  const selectTab = (id) => {
    setActiveTab(id)
    setSidebarOpen(false)
  }

  return (
    <div
      className="fixed left-0 right-0 top-0 z-0 flex flex-col overflow-hidden bg-background"
      style={{
        height: 'var(--vh, 100dvh)',
        maxHeight: 'var(--vh, 100dvh)'
      }}
    >
      {!authReady ? (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">Loading…</div>
      ) : !authenticated && !isDemoMode ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p role="alert" className="text-sm text-muted-foreground">{authError || 'Could not open this queue.'}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" onClick={() => { setAuthReady(false); refreshSession() }}>Try again</Button>
            <a href="/account/dashboard" className={buttonVariants()}>Go to dashboard</a>
          </div>
        </div>
      ) : !authenticated ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-y-contain scroll-pb-8 [-webkit-overflow-scrolling:touch]">
          {isDemoMode && (
            <div className="bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3 shrink-0">
              Demo mode: admin password is <strong>demo</strong>. Data is stored locally in your browser.
            </div>
          )}
          <AdminLogin totpRequired={totpRequired} onSuccess={handleLoginSuccess} />
        </div>
      ) : (
        <>
          <ProductTour onJumpToTab={selectTab} />
          {isDemoMode && (
            <div className="bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3 shrink-0">
              Demo mode: guest UI uses browser storage. Admin password is <strong>demo</strong>.{' '}
              <a href={import.meta.env.BASE_URL.replace(/\/?admin\/?$/, '/')} className="underline font-medium">
                Open guest app
              </a>
            </div>
          )}
          <DonationNudge />
          <header className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3 pt-safe pl-safe pr-safe">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent active:bg-accent/80 md:hidden touch-manipulation"
                aria-label="Open menu"
                aria-expanded={sidebarOpen}
              >
                <Menu className="h-6 w-6" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold leading-tight sm:text-xl">SpotiQueue Admin</h1>
                <p className="truncate text-xs text-muted-foreground md:hidden">{activeLabel}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!isDemoMode && (
                <a href="/account/dashboard" className="inline-flex h-10 items-center rounded-md px-2 text-sm text-muted-foreground hover:text-foreground sm:h-8">
                  Dashboard
                </a>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Log out"
                disabled={loggingOut}
                onClick={handleLogout}
                className="h-10 min-h-[40px] gap-1.5 px-3 sm:h-8 sm:min-h-0"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">{loggingOut ? 'Signing out…' : 'Log out'}</span>
              </Button>
              <ThemeToggle />
            </div>
          </header>

          {sidebarOpen && (
            <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
              <div
                className="absolute inset-0 bg-black/50"
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute inset-y-0 left-0 flex w-[min(20rem,calc(100vw-2.5rem))] max-w-[min(20rem,85vw)] flex-col border-r bg-background shadow-xl">
                <div className="flex items-center justify-between border-b px-4 py-3 pt-safe">
                  <span className="text-sm font-semibold">Sections</span>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    className="inline-flex h-11 min-w-11 items-center justify-center rounded-lg hover:bg-accent touch-manipulation"
                    aria-label="Close menu"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3 pb-safe" aria-label="Admin sections">
                  {tabs.map((tab) => (
                    <button
                      type="button"
                      key={tab.id}
                      onClick={() => selectTab(tab.id)}
                      className={cn(
                        'min-h-[48px] rounded-xl px-4 py-3 text-left text-base font-medium transition-colors touch-manipulation',
                        activeTab === tab.id
                          ? 'bg-primary text-primary-foreground'
                          : 'text-foreground hover:bg-accent active:bg-accent/80'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </nav>
              </div>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1">
              <nav className="hidden w-48 shrink-0 flex-col gap-1 border-r p-4 md:flex">
                {tabs.map((tab) => (
                  <button
                    type="button"
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'rounded-lg px-4 py-2 text-left text-sm font-medium transition-colors',
                      activeTab === tab.id
                        ? 'bg-primary text-primary-foreground'
                        : 'hover:bg-accent text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>

              <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-4 sm:p-6 pb-safe [-webkit-overflow-scrolling:touch]">
                {activeTab === 'live' && <LiveQueue />}
                {activeTab === 'spotify' && <SpotifyConnect />}
                {activeTab === 'songs' && <SongLists />}
                {activeTab === 'allowlist' && <GuestAllowlist />}
                {activeTab === 'theme' && <QueueTheme />}
                {activeTab === 'qr' && <QrCode />}
                {activeTab === 'prequeue' && <PrequeueManagement />}
                {activeTab === 'devices' && <DeviceManagement />}
                {activeTab === 'banned' && <BannedTracks />}
                {activeTab === 'config' && <Configuration />}
                {activeTab === 'host' && <HostSettings />}
                {activeTab === 'stats' && <Stats />}
              </main>
            </div>

            <footer className="shrink-0 border-t px-4 py-2 pb-safe pl-safe pr-safe flex flex-wrap items-center gap-x-4 gap-y-1">
              <a
                href="https://github.com/stroepwafel/spotiqueue"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground/80 sm:min-h-0"
              >
                <Github className="h-3.5 w-3.5" />
                GitHub
              </a>
            </footer>
          </div>
        </>
      )}
    </div>
  )
}

export default App
