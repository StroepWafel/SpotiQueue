import { useState, useEffect, useMemo } from 'react'
import axios, { getInstanceSlug, queueHref, getAccountUrl, getDashboardUrl, isDemoMode } from '@/lib/api'
import { ThemeToggle } from './components/theme-toggle'
import NowPlaying from './components/NowPlaying'
import QueueForm from './components/QueueForm'
import Queue from './components/Queue'
import { GuestQueueProvider, useGuestQueue } from './context/GuestQueueContext'
import { GuestPublicConfigProvider, useGuestPublicConfig } from './context/GuestPublicConfigContext'
import { Github, MonitorPlay, Settings } from 'lucide-react'
import GoogleIcon from './components/GoogleIcon'
import DiscordIcon from './components/DiscordIcon'
import SpotifyUnavailable from './components/SpotifyUnavailable'
import { GuestFooter } from './components/GuestFooter'
import BrandMark from './components/BrandMark'
import BigscreenPromo from './components/BigscreenPromo'
import usePageTitle from './lib/usePageTitle'
import { applyQueueTheme, clearQueueTheme } from './lib/queueTheme'

function GuestNowPlaying({ adminHref }) {
  const { displayTrack, displayFetchedAt, displayPlaybackAnchor, serverQueue } = useGuestQueue()
  const spotify = serverQueue?.spotify
  if (spotify && spotify.available === false) return <SpotifyUnavailable spotify={spotify} adminUrl={adminHref} />
  return (
    <NowPlaying
      track={displayTrack}
      fetchedAt={displayFetchedAt}
      playbackAnchor={displayPlaybackAnchor}
    />
  )
}

function GuestQueueForm(props) {
  const { serverQueue } = useGuestQueue()
  const spotify = serverQueue?.spotify
  if (spotify && spotify.available === false && spotify.state !== 'unreachable') return null
  return <QueueForm {...props} />
}

function AppContent({ slug }) {
  const bigscreenHref = queueHref('bigscreen')
  const { publicConfig } = useGuestPublicConfig()
  const [fingerprintReady, setFingerprintReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [requiresUsername, setRequiresUsername] = useState(false)
  const [requiresAuth, setRequiresAuth] = useState(false)
  const [requiresGoogleAuth, setRequiresGoogleAuth] = useState(false)
  const [requiresGithubAuth, setRequiresGithubAuth] = useState(false)
  const [requiresDiscordAuth, setRequiresDiscordAuth] = useState(false)
  const [optionalGoogleAuth, setOptionalGoogleAuth] = useState(false)
  const [optionalGithubAuth, setOptionalGithubAuth] = useState(false)
  const [optionalDiscordAuth, setOptionalDiscordAuth] = useState(false)
  const [githubConfigured, setGithubConfigured] = useState(false)
  const [googleConfigured, setGoogleConfigured] = useState(false)
  const [discordConfigured, setDiscordConfigured] = useState(false)
  const [authError, setAuthError] = useState('')
  const [username, setUsername] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [savingUsername, setSavingUsername] = useState(false)
  const [adminHref, setAdminHref] = useState(null)
  const [guestInviteOnly, setGuestInviteOnly] = useState(false)
  const [guestWhitelistRequestPending, setGuestWhitelistRequestPending] = useState(false)
  const [whitelistRequestBusy, setWhitelistRequestBusy] = useState(false)
  const [whitelistRequestError, setWhitelistRequestError] = useState('')
  const [whitelistRequestNote, setWhitelistRequestNote] = useState('')
  const [isOwner, setIsOwner] = useState(false)
  const instanceName = useMemo(() => {
    const name = (publicConfig?.instance_name || '').trim()
    return name || slug || ''
  }, [publicConfig, slug])

  const queueingEnabled = publicConfig?.queueing_enabled !== false
  const songWhitelistVisible = publicConfig?.song_whitelist_visible !== false
  const songBlacklistVisible = publicConfig?.song_blacklist_visible !== false
  const songListsVisible =
    songWhitelistVisible || songBlacklistVisible || publicConfig?.song_lists_visible !== false
  const queueTimeEstimates = useMemo(
    () => ({
      showQueueLength: publicConfig?.guest_show_queue_length_estimate === true,
      showTimeUntil: publicConfig?.guest_show_song_time_until === true
    }),
    [publicConfig]
  )

  usePageTitle(instanceName || slug || 'Queue')

  useEffect(() => {
    const theme = publicConfig?.theme
    if (theme?.enabled && theme.colors) applyQueueTheme(theme.colors)
    else clearQueueTheme()
  }, [publicConfig?.theme])

  const applyFingerprintAuth = (d) => {
    setFingerprintReady(!!d.ready)
    setRequiresUsername(!!d.requires_username)
    const needGoogle = !!d.requires_google_auth
    const needGithub = !!d.requires_github_auth
    const needDiscord = !!d.requires_discord_auth
    setRequiresGoogleAuth(needGoogle)
    setRequiresGithubAuth(needGithub)
    setRequiresDiscordAuth(needDiscord)
    setOptionalGoogleAuth(!!d.optional_google_auth)
    setOptionalGithubAuth(!!d.optional_github_auth)
    setOptionalDiscordAuth(!!d.optional_discord_auth)
    setRequiresAuth(
      needGoogle || needGithub || needDiscord || !!d.requires_supplementary_choice
    )
    setGithubConfigured(!!d.github_oauth_configured)
    setGoogleConfigured(!!d.google_oauth_configured)
    setDiscordConfigured(!!d.discord_oauth_configured)
    const whitelistOn = !!d.guest_whitelist_enabled
    const blockedReason = d.guest_whitelist_blocked_reason || null
    setGuestInviteOnly(whitelistOn && blockedReason === 'not_allowlisted')
    setGuestWhitelistRequestPending(!!d.guest_whitelist_request_pending)
  }

  const submitWhitelistAccessRequest = async () => {
    setWhitelistRequestBusy(true)
    setWhitelistRequestError('')
    try {
      const { data } = await axios.post('/api/fingerprint/whitelist-request', {
        message: whitelistRequestNote.trim() || undefined
      })
      setGuestWhitelistRequestPending(true)
      if (data?.message) {
        setWhitelistRequestNote('')
      }
    } catch (err) {
      setWhitelistRequestError(err.response?.data?.error || 'Could not send access request.')
    } finally {
      setWhitelistRequestBusy(false)
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (
      params.get('github_auth') === 'success' ||
      params.get('google_auth') === 'success' ||
      params.get('discord_auth') === 'success'
    ) {
      window.history.replaceState({}, '', window.location.pathname)
    }
    if (params.get('error')) {
      const err = params.get('error')
      setAuthError(
        /^(github|google|discord)_(auth|token)_failed$/.test(err)
          ? 'Authentication failed. Please try again.'
          : err
      )
      window.history.replaceState({}, '', window.location.pathname)
    }

    axios.post('/api/fingerprint/generate')
      .then(response => {
        applyFingerprintAuth(response.data || {})
        setLoading(false)
      })
      .catch(error => {
        const d = error.response?.data || {}
        if (d.requires_username || d.requires_github_auth || d.requires_google_auth || d.requires_discord_auth) {
          applyFingerprintAuth(d)
        } else {
          console.error('Error generating fingerprint:', error)
        }
        setLoading(false)
      })

  }, [slug])

  useEffect(() => {
    let cancelled = false
    axios.get('/api/admin/session')
      .then((sessionRes) => {
        if (cancelled) return
        if (!sessionRes.data?.authenticated) {
          setAdminHref(null)
          setIsOwner(false)
          return
        }
        setIsOwner(true)
        const url = (publicConfig?.admin_panel_url || '').trim()
        if (url) {
          setAdminHref(url)
          return
        }
        setAdminHref(queueHref('admin'))
      })
      .catch(() => {
        if (!cancelled) {
          setAdminHref(null)
          setIsOwner(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [slug, publicConfig?.admin_panel_url])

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
      applyFingerprintAuth(response.data || {})
      setFingerprintReady(!!response.data.ready)
      setRequiresUsername(false)
    } catch (error) {
      setUsernameError(error.response?.data?.error || 'Failed to set username')
    } finally {
      setSavingUsername(false)
    }
  }

  if (loading) {
    return (
      <div className="product-shell min-h-[100dvh] flex items-center justify-center bg-background">
        <div className="text-muted-foreground animate-pulse">Loading...</div>
      </div>
    )
  }

  const handleGithubLogin = async () => {
    try {
      const res = await axios.get(`/api/github/login?return_to=/${slug}`)
      window.location.href = res.data.authUrl
    } catch (e) {
      setAuthError('GitHub OAuth not configured')
    }
  }

  const handleGoogleLogin = async () => {
    try {
      const res = await axios.get(`/api/google/login?return_to=/${slug}`)
      window.location.href = res.data.authUrl
    } catch (e) {
      setAuthError('Google OAuth not configured')
    }
  }

  const handleDiscordLogin = async () => {
    try {
      const res = await axios.get(`/api/discord/login?return_to=/${slug}`)
      window.location.href = res.data.authUrl
    } catch (e) {
      setAuthError('Discord OAuth not configured')
    }
  }

  const requiredLabels = [
    requiresGoogleAuth && 'Google',
    requiresGithubAuth && 'GitHub',
    requiresDiscordAuth && 'Discord'
  ].filter(Boolean)

  const showGoogleButton = (requiresGoogleAuth || optionalGoogleAuth) && googleConfigured
  const showGithubButton = (requiresGithubAuth || optionalGithubAuth) && githubConfigured
  const showDiscordButton = (requiresDiscordAuth || optionalDiscordAuth) && discordConfigured
  const hasOptionalProviders = optionalGoogleAuth || optionalGithubAuth || optionalDiscordAuth
  const optionalTierLabels = [
    optionalGoogleAuth && 'Google',
    optionalGithubAuth && 'GitHub',
    optionalDiscordAuth && 'Discord'
  ].filter(Boolean)

  if (requiresAuth) {
    return (
      <div className="product-shell flex min-h-[100dvh] items-start justify-center overflow-y-auto bg-background p-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] sm:items-center sm:py-6">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 sm:p-8 shadow">
          <h1 className="font-display text-xl sm:text-2xl font-bold mb-2">Sign in to continue</h1>
          <p className="text-muted-foreground mb-6">
            {requiredLabels.length
              ? `Sign in with ${requiredLabels.join(' and ')}.${hasOptionalProviders ? ' Then choose one optional provider below.' : ''}`
              : optionalTierLabels.length
                ? `Sign in with at least one of ${optionalTierLabels.join(', ')}.`
                : 'You need to sign in to queue songs.'}
          </p>
          {authError && <div className="mb-4 text-sm text-destructive">{authError}</div>}
          <div className="space-y-2">
            {showGoogleButton && (
              <button
                onClick={handleGoogleLogin}
                className="w-full flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-3 min-h-[48px] hover:bg-accent active:bg-accent/80 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <GoogleIcon />
                Sign in with Google
                {optionalGoogleAuth && !requiresGoogleAuth ? (
                  <span className="text-xs text-muted-foreground">(one-of)</span>
                ) : null}
              </button>
            )}
            {showGithubButton && (
              <button
                onClick={handleGithubLogin}
                className="w-full flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-3 min-h-[48px] hover:bg-accent active:bg-accent/80 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Github className="h-5 w-5" /> Sign in with GitHub
                {optionalGithubAuth && !requiresGithubAuth ? (
                  <span className="text-xs text-muted-foreground">(one-of)</span>
                ) : null}
              </button>
            )}
            {showDiscordButton && (
              <button
                onClick={handleDiscordLogin}
                className="w-full flex items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-3 min-h-[48px] hover:bg-accent active:bg-accent/80 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <DiscordIcon className="h-5 w-5 text-[#5865F2]" /> Sign in with Discord
                {optionalDiscordAuth && !requiresDiscordAuth ? (
                  <span className="text-xs text-muted-foreground">(one-of)</span>
                ) : null}
              </button>
            )}
          </div>
          {((requiresGoogleAuth && !googleConfigured) ||
            (requiresGithubAuth && !githubConfigured) ||
            (requiresDiscordAuth && !discordConfigured)) && (
            <p className="mt-4 text-sm text-muted-foreground">OAuth is not configured. Contact the admin.</p>
          )}
          <a
            href={bigscreenHref}
            className="mt-6 hidden sm:inline-flex w-full items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
          >
            <MonitorPlay className="h-4 w-4" />
            Open TV / bigscreen
          </a>
        </div>
      </div>
    )
  }

  if (guestInviteOnly) {
    return (
      <div className="product-shell flex min-h-[100dvh] items-start justify-center overflow-y-auto bg-background p-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] sm:items-center sm:py-6">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 sm:p-8 shadow">
          <h1 className="font-display text-xl sm:text-2xl font-bold mb-2">Invite only</h1>
          <p className="text-muted-foreground mb-4">
            This queue is restricted to approved guests. Ask the host to allow you, or send a request below.
          </p>
          {guestWhitelistRequestPending ? (
            <p className="mb-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground" role="status">
              Your access request is waiting for the host.
            </p>
          ) : (
            <div className="mb-4 space-y-3">
              <label htmlFor="whitelist-request-note" className="text-sm font-medium">
                Request access
              </label>
              <textarea
                id="whitelist-request-note"
                value={whitelistRequestNote}
                onChange={(e) => setWhitelistRequestNote(e.target.value)}
                placeholder="Optional note for the host (name, table, etc.)"
                maxLength={300}
                rows={3}
                disabled={whitelistRequestBusy}
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {whitelistRequestError && (
                <p className="text-sm text-destructive" role="alert">{whitelistRequestError}</p>
              )}
              <button
                type="button"
                disabled={whitelistRequestBusy}
                onClick={submitWhitelistAccessRequest}
                className="w-full inline-flex items-center justify-center rounded-md bg-primary px-4 py-3 min-h-[44px] text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 touch-manipulation"
              >
                {whitelistRequestBusy ? 'Sending…' : 'Request access'}
              </button>
            </div>
          )}
          <a
            href={bigscreenHref}
            className="mt-6 hidden sm:inline-flex w-full items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
          >
            <MonitorPlay className="h-4 w-4" />
            Open TV / bigscreen
          </a>
        </div>
      </div>
    )
  }

  if (requiresUsername && !requiresAuth && !guestInviteOnly) {
    return (
      <div className="product-shell flex min-h-[100dvh] items-start justify-center overflow-y-auto bg-background p-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] sm:items-center sm:py-6">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 sm:p-8 shadow">
          <h1 className="font-display text-xl sm:text-2xl font-bold mb-2">What should we call you?</h1>
          <p className="text-muted-foreground mb-6">Enter a display name to continue.</p>
          <form onSubmit={handleUsernameSubmit} className="space-y-4">
            <input
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value)
                setUsernameError('')
              }}
              placeholder="Your name"
              aria-label="Display name"
              aria-invalid={!!usernameError}
              className={`flex h-12 min-h-[44px] w-full rounded-md border bg-transparent px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${usernameError ? 'border-destructive field-shake' : 'border-input'}`}
              maxLength={50}
              autoComplete="nickname"
              autoFocus
            />
            {usernameError && (
              <div className="text-sm text-destructive" role="alert">{usernameError}</div>
            )}
            <button
              type="submit"
              disabled={savingUsername}
              className="w-full inline-flex items-center justify-center rounded-md bg-primary px-4 py-3 min-h-[44px] text-sm font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/80 disabled:opacity-50 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {savingUsername ? 'Saving…' : 'Continue'}
            </button>
          </form>
          <a
            href={bigscreenHref}
            className="mt-6 hidden sm:inline-flex w-full items-center justify-center gap-2 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
          >
            <MonitorPlay className="h-4 w-4" />
            Open TV / bigscreen
          </a>
        </div>
      </div>
    )
  }

  return (
    <div className="product-shell flex min-h-[100dvh] flex-col overflow-x-hidden bg-background">
      <header className="flex justify-between items-center px-4 py-3 gap-2 pt-[max(0.75rem,env(safe-area-inset-top,0px))] border-b border-border/60 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {isOwner && !isDemoMode ? (
            <a
              href={getDashboardUrl()}
              title="SpotiQueue dashboard"
              aria-label="SpotiQueue dashboard"
              className="flex min-w-0 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandMark size="md" />
              <p className="font-display text-sm font-semibold text-primary truncate">SpotiQueue</p>
            </a>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <BrandMark size="md" />
              <p className="font-display text-sm font-semibold text-primary truncate">SpotiQueue</p>
            </div>
          )}
          <div className="relative hidden sm:block shrink-0">
            <a
              href={bigscreenHref}
              title="Open bigscreen / TV view"
              aria-label="Open bigscreen / TV view"
              className="inline-flex p-2.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
            >
              <MonitorPlay className="h-5 w-5" />
            </a>
            <BigscreenPromo href={bigscreenHref} />
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isOwner && !isDemoMode && (
            <>
              <a
                href={getDashboardUrl()}
                title="Dashboard"
                className="inline-flex items-center rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
              >
                Dashboard
              </a>
              <a
                href={getAccountUrl()}
                title="Account"
                className="hidden sm:inline-flex items-center rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
              >
                Account
              </a>
            </>
          )}
          {adminHref && (
            <a
              href={adminHref}
              title="Open admin"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors touch-manipulation"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Admin</span>
            </a>
          )}
          <ThemeToggle />
        </div>
      </header>
      <main className="container max-w-2xl mx-auto flex-1 w-full px-4 pb-8 pt-6">
        {instanceName && (
          <p className="text-sm font-medium text-muted-foreground mb-1">{instanceName}</p>
        )}
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight mb-6">Queue a Song</h1>
        <GuestQueueProvider fingerprintReady={fingerprintReady} instanceSlug={slug}>
          <GuestNowPlaying adminHref={adminHref} />
          {!queueingEnabled ? (
            <div className="rounded-xl border border-border bg-card/40 px-4 py-6 text-sm text-muted-foreground">
              Queueing is closed right now. Check back later, or ask the host when requests reopen.
            </div>
          ) : (
            <GuestQueueForm
              isOwner={isOwner}
              adminHref={adminHref}
              songListNotice={
                songListsVisible && slug
                  ? {
                      slug,
                      whitelistVisible: songWhitelistVisible,
                      blacklistVisible: songBlacklistVisible
                    }
                  : null
              }
            />
          )}
          <Queue
            fingerprintReady={fingerprintReady}
            instanceSlug={slug}
            queueTimeEstimates={queueTimeEstimates}
          />
        </GuestQueueProvider>
      </main>
      <GuestFooter />
    </div>
  )
}

function App() {
  const slug = isDemoMode ? 'demo' : getInstanceSlug()
  return (
    <GuestPublicConfigProvider instanceSlug={slug}>
      <AppContent slug={slug} />
    </GuestPublicConfigProvider>
  )
}

export default App
