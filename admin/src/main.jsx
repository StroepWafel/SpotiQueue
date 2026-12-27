import React from 'react'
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
import { getDashboardUrl } from './lib/api'
import { isAdminPath } from './lib/adminTabs'

function InvalidAdminUrl() {
  return (
    <div className="product-shell flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h1 className="font-display text-2xl font-semibold text-foreground">Page not found</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        This admin URL isn't valid. Open the queue from your dashboard.
      </p>
      <a
        href={getDashboardUrl()}
        className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Go to dashboard
      </a>
    </div>
  )
}

const validPath = import.meta.env.VITE_DEMO_MODE === 'true' || isAdminPath(window.location.pathname)

const root = ReactDOM.createRoot(document.getElementById('root'))
root.render(
  <React.StrictMode>
    <ThemeProvider>
      {validPath ? <App /> : <InvalidAdminUrl />}
    </ThemeProvider>
  </React.StrictMode>
)
