import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from './components/theme-provider'
import '@fontsource/dm-sans/600.css'
import '@fontsource/dm-sans/700.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@shared/product-theme.css'
import './index.css'
import '@shared/compact-mode.css'
import App from './App'
import Display from './components/Display'
import SongListsPage from './components/SongListsPage'
import OAuthLinkConsent from './components/OAuthLinkConsent'
import InstanceExistenceGate from './components/InstanceExistenceGate'

const root = ReactDOM.createRoot(document.getElementById('root'))

function guestSlugFromPath() {
  if (typeof window === 'undefined') return 'demo'
  const parts = window.location.pathname.split('/').filter(Boolean)
  if (!parts.length) return ''
  const first = parts[0].toLowerCase()
  if (first === 'account' || first === '_admin') return ''
  return first
}

function RootSlugGuard({ children }) {
  const [blocked, setBlocked] = useState(() => {
    if (import.meta.env.VITE_DEMO_MODE === 'true') return false
    return !guestSlugFromPath()
  })

  useEffect(() => {
    if (import.meta.env.VITE_DEMO_MODE === 'true') return
    if (guestSlugFromPath()) {
      setBlocked(false)
      return
    }
    let cancelled = false
    fetch('/api/public/root-redirect', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('redirect failed'))))
      .then((data) => {
        if (cancelled) return
        const target = data?.redirect || '/account/'
        window.location.replace(target)
      })
      .catch(() => {
        if (!cancelled) window.location.replace('/account/')
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (blocked) {
    return (
      <div className="product-shell flex min-h-dvh items-center justify-center text-sm">
        <span className="text-muted-foreground">Redirecting…</span>
      </div>
    )
  }
  return children
}

function routeKind() {
  if (typeof window === 'undefined') return 'queue'
  const path = window.location.pathname.replace(/\/$/, '')
  if (path.endsWith('/display') || path.endsWith('/bigscreen')) return 'display'
  if (path.endsWith('/songs')) return 'songs'
  if (path.endsWith('/oauth/link-consent')) return 'oauth-consent'
  return 'queue'
}

function Root() {
  const kind = routeKind()
  return (
    <InstanceExistenceGate slug={guestSlugFromPath()} surface={kind}>
      <Route kind={kind} />
    </InstanceExistenceGate>
  )
}

function Route({ kind }) {
  if (kind === 'display') return <Display />
  if (kind === 'songs') return <SongListsPage />
  if (kind === 'oauth-consent') return <OAuthLinkConsent />
  return (
    <RootSlugGuard>
      <App />
    </RootSlugGuard>
  )
}

root.render(
  <React.StrictMode>
    <ThemeProvider>
      <Root />
    </ThemeProvider>
  </React.StrictMode>
)
