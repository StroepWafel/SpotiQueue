import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource/dm-sans/600.css'
import '@fontsource/dm-sans/700.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import './index.css'
import './compact-mode.css'
import App from './App.jsx'
import { SessionProvider } from './lib/session.jsx'
import { UpdatesProvider } from './lib/updates.jsx'
import { ThemeProvider } from './components/theme-provider.jsx'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename="/account">
      <SessionProvider>
        <ThemeProvider>
          <UpdatesProvider>
            <App />
          </UpdatesProvider>
        </ThemeProvider>
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>
)
