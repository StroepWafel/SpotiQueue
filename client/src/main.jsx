import React from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from './components/theme-provider'
import './index.css'
import App from './App'
import Display from './components/Display'
import SongListsPage from './components/SongListsPage'
import OAuthLinkConsent from './components/OAuthLinkConsent'

const root = ReactDOM.createRoot(document.getElementById('root'))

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
    <ThemeProvider defaultTheme="system" storageKey="spotiqueue-theme">
      <App />
    </ThemeProvider>
  )
}

root.render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
)
