import { useState, useEffect } from 'react'
import axios, { queueHref } from '@/lib/api'
import { ThemeToggle } from './components/theme-toggle'
import NowPlaying from './components/NowPlaying'
import QueueForm from './components/QueueForm'
import Queue from './components/Queue'
import SpotifyUnavailable from './components/SpotifyUnavailable'
import { Github, MonitorPlay, ListMusic, Settings } from 'lucide-react'
import BrandMark from './components/BrandMark'
import GoogleIcon from './components/GoogleIcon'
import { useHostAdminUrl } from './hooks/useHostAdminUrl'
import GuestLocalAuth from './components/GuestLocalAuth'
import { useQueueTheme } from './hooks/useQueueTheme'
import { GuestFooter } from './components/GuestFooter'

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

function App() {
  const [fingerprintId, setFingerprintId] = useState(null)
  const [nowPlaying, setNowPlaying] = useState(null)
  const [spotifyUnavailable, setSpotifyUnavailable] = useState(null)
  const [loading, setLoading] = useState(true)
  const [requiresUsername, setRequiresUsername] = useState(false)
  const [requiresAuth, setRequiresAuth] = useState(false)
  const [githubConfigured, setGithubConfigured] = useState(false)
  const [googleConfigured, setGoogleConfigured] = useState(false)
  const [requiresGuestLocalAuth, setRequiresGuestLocalAuth] = useState(false)
  const [publicConfig, setPublicConfig] = useState(null)
  useQueueTheme()
  const adminUrl = useHostAdminUrl()
  const [authError, setAuthError] = useState('')
  const [username, setUsername] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [savingUsername, setSavingUsername] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const oauthError = params.get('error')
    if (oauthError) {
      setAuthError(/^(github|google)_(auth|token)_failed$/.test(oauthError)
        ? 'Authentication failed. Please try again.'
        : oauthError)
    }
    if (oauthError || params.get('github_auth') === 'success' || params.get('google_auth') === 'success') {
      window.history.replaceState({}, '', window.location.pathname)
    }

    axios.get('/api/config/public').then((r) => setPublicConfig(r.data)).catch(() => {})

    axios.post('/api/fingerprint/generate')
      .then(response => {
        const d = response.data
        setFingerprintId(d.fingerprint_id)
        setRequiresUsername(d.requires_username || false)
        setRequiresAuth(!!(d.requires_github_auth || d.requires_google_auth))
        setGithubConfigured(d.github_oauth_configured || false)
        setGoogleConfigured(d.google_oauth_configured || false)
        setRequiresGuestLocalAuth(!!d.requires_guest_local_auth)
        setLoading(false)
      })
      .catch(error => {
        const d = error.response?.data || {}
        if (d.requires_username || d.requires_github_auth || d.requires_google_auth || d.requires_guest_local_auth) {
          setRequiresUsername(!!d.requires_username)
          setRequiresAuth(!!(d.requires_github_auth || d.requires_google_auth))
          setRequiresGuestLocalAuth(!!d.requires_guest_local_auth)
          setGithubConfigured(d.github_oauth_configured || false)
          setGoogleConfigured(d.google_oauth_configured || false)
        } else {
          console.error('Error generating fingerprint:', error)
        }
        setLoading(false)
      })

    const updateNowPlaying = () => {
      axios.get('/api/now-playing')
        .then(response => setNowPlaying(response.data.track))
        .catch(error => console.error('Error fetching now playing:', error))
    }

    updateNowPlaying()
    const interval = setInterval(updateNowPlaying, 3000)
    return () => clearInterval(interval)
  }, [])

  const handleUsernameSubmit = async (e) => {
    e.preventDefault()
    setUsernameError('')

    if (!username.trim()) {
      setUsernameError('Please enter your name')
      return
    }
    if (username.length > 50) {
      setUsernameError('Username must be 50 characters or less')
      return
    }

    setSavingUsername(true)
    try {
      const response = await axios.post('/api/fingerprint/generate', {
        username: username.trim()
      })
      setFingerprintId(response.data.fingerprint_id)
      setRequiresUsername(false)
    } catch (error) {
      setUsernameError(error.response?.data?.error || 'Failed to set username')
    } finally {
      setSavingUsername(false)
    }
  }


  const displayHref = queueHref('display')
  const instanceName = (publicConfig?.instance_name || '').trim()

  if (loading) {
    return (
      <div className="product-shell flex min-h-dvh items-center justify-center">
        <div className="text-muted-foreground animate-pulse">Loading...</div>
      </div>
    )
  }

  const handleGithubLogin = async () => {
    try {
      const res = await axios.get('/api/github/login')
      window.location.href = res.data.authUrl
    } catch (e) {
      setAuthError('GitHub OAuth not configured')
    }
  }

  const handleGoogleLogin = async () => {
    try {
      const res = await axios.get('/api/google/login')
      window.location.href = res.data.authUrl
    } catch (e) {
      setAuthError('Google OAuth not configured')
    }
  }

  const gateDisplayLink = (
    <a
      href={displayHref}
      className="mt-6 hidden w-full items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground touch-manipulation sm:inline-flex"
    >
      <MonitorPlay className="h-4 w-4" aria-hidden />
      Open display mode
    </a>
  )

  if (requiresGuestLocalAuth) {
    return (
      <div className="product-shell guest-gate">
        <GuestLocalAuth
          onSuccess={(data) => {
            setFingerprintId(data.fingerprint_id)
            setRequiresGuestLocalAuth(false)
          }}
        />
      </div>
    )
  }

  if (requiresAuth) {
    return (
      <div className="product-shell guest-gate">
        <div className="guest-gate-card panel-enter">
          <h1 className="mb-2 font-display text-xl font-bold sm:text-2xl">Sign in to continue</h1>
          <p className="mb-6 text-muted-foreground">You need to sign in to queue songs.</p>
          {authError && <div role="alert" className="mb-4 text-sm text-red-600 dark:text-red-400">{authError}</div>}
          <div className="space-y-2">
            {googleConfigured && (
              <button type="button" onClick={handleGoogleLogin} className="guest-secondary">
                <GoogleIcon className="h-5 w-5" />
                Sign in with Google
              </button>
            )}
            {githubConfigured && (
              <button type="button" onClick={handleGithubLogin} className="guest-secondary">
                <Github className="h-5 w-5" aria-hidden /> Sign in with GitHub
              </button>
            )}
          </div>
          {!githubConfigured && !googleConfigured && (
            <p className="mt-4 text-sm text-muted-foreground">OAuth is not configured. Contact the admin.</p>
          )}
          {gateDisplayLink}
        </div>
      </div>
    )
  }

  if (requiresUsername) {
    return (
      <div className="product-shell guest-gate">
        <div className="guest-gate-card panel-enter">
          <h1 className="mb-2 font-display text-xl font-bold sm:text-2xl">What should we call you?</h1>
          <p className="mb-6 text-muted-foreground">Enter a display name to continue.</p>
          <form noValidate onSubmit={handleUsernameSubmit} className="space-y-4">
            <div>
              <label htmlFor="guest-name" className="mb-2 block text-sm font-medium">Display name</label>
              <input
                id="guest-name"
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value)
                  setUsernameError('')
                }}
                placeholder="Your name"
                aria-invalid={!!usernameError}
                aria-describedby={usernameError ? 'guest-name-error' : undefined}
                className={`guest-input ${usernameError ? 'field-shake' : ''}`}
                maxLength={50}
                autoComplete="nickname"
                autoFocus
              />
              {usernameError && (
                <p id="guest-name-error" role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{usernameError}</p>
              )}
            </div>
            <button type="submit" disabled={savingUsername} className="guest-primary">
              {savingUsername ? 'Saving…' : 'Continue'}
            </button>
          </form>
          {gateDisplayLink}
        </div>
      </div>
    )
  }

  const brand = (
    <>
      <BrandMark size="md" />
      <span className="truncate font-display text-sm font-semibold text-primary">SpotiQueue</span>
    </>
  )
  const headerLink = 'inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground touch-manipulation sm:h-9 sm:min-w-0'

  return (
    <div className="product-shell flex min-h-dvh flex-col overflow-x-hidden">
      {isDemoMode && (
        <div className="bg-amber-500/90 text-amber-950 text-center text-xs sm:text-sm py-1.5 px-3">
          Demo mode. Data is stored locally in your browser and the admin password is <strong>demo</strong>.{' '}
          <a href={queueHref('admin/')} className="underline font-medium">
            Open admin panel
          </a>
        </div>
      )}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          {adminUrl && !isDemoMode ? (
            <a href="/account/dashboard" title="SpotiQueue dashboard" aria-label="SpotiQueue dashboard" className="flex min-w-0 items-center gap-2 rounded-md">
              {brand}
            </a>
          ) : (
            <div className="flex min-w-0 items-center gap-2">{brand}</div>
          )}
          <a href={displayHref} title="Open display mode" aria-label="Open display mode" className="guest-icon-link hidden shrink-0 sm:inline-flex">
            <MonitorPlay className="h-5 w-5" aria-hidden />
          </a>
          {(publicConfig?.song_lists_visible || publicConfig?.song_whitelist_visible) && (
            <a href={queueHref('songs')} title="Song lists" aria-label="Song lists" className="guest-icon-link shrink-0">
              <ListMusic className="h-5 w-5" aria-hidden />
            </a>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {adminUrl && !isDemoMode && (
            <>
              <a href="/account/dashboard" className={`${headerLink} hidden md:inline-flex`}>Dashboard</a>
              <a href="/account/settings" className={`${headerLink} hidden md:inline-flex`}>Account</a>
            </>
          )}
          {adminUrl && (
            <a href={adminUrl} title="Open admin" aria-label="Open admin" className={headerLink}>
              <Settings className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Admin</span>
            </a>
          )}
          <ThemeToggle />
        </div>
      </header>
      <main className="panel-enter container mx-auto w-full max-w-2xl flex-1 px-4 pb-8 pt-6">
        {instanceName && (
          <p className="mb-1 truncate text-sm font-medium text-muted-foreground">{instanceName}</p>
        )}
        <h1 className="mb-6 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Queue a Song</h1>
        {spotifyUnavailable ? <SpotifyUnavailable spotify={spotifyUnavailable} adminUrl={adminUrl} /> : <NowPlaying track={nowPlaying} />}
        <QueueForm fingerprintId={fingerprintId} unavailable={!!spotifyUnavailable} />
        <Queue fingerprintId={fingerprintId} onSpotifyChange={setSpotifyUnavailable} />
      </main>
      <GuestFooter />
    </div>
  )
}

export default App
