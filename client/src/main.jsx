import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from './components/theme-provider'
import './index.css'
import App from './App'
import Display from './components/Display'
import SongListsPage from './components/SongListsPage'
import OAuthLinkConsent from './components/OAuthLinkConsent'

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
      <div className="min-h-screen min-h-[100dvh] flex items-center justify-center bg-background text-muted-foreground text-sm">
        Redirecting…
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
  if (kind === 'display') return <Display />
  if (kind === 'songs') {
    return (
      <ThemeProvider defaultTheme="system" storageKey="spotiqueue-theme">
        <SongListsPage />
      </ThemeProvider>
    )
  }
  if (kind === 'oauth-consent') {
    return (
      <ThemeProvider defaultTheme="system" storageKey="spotiqueue-theme">
        <OAuthLinkConsent />
      </ThemeProvider>
    )
  }
  return (
    <RootSlugGuard>
      <ThemeProvider defaultTheme="system" storageKey="spotiqueue-theme">
        <App />
      </ThemeProvider>
    </RootSlugGuard>
  )
}

root.render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
)
