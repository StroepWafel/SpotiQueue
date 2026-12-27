import axios from 'axios'
import { installDemoMock } from '@demo/installMock.js'

axios.defaults.withCredentials = true

function resolveQueueSlugFromPath() {
  if (typeof window === 'undefined') return ''
  const parts = window.location.pathname.split('/').filter(Boolean)
  if (!parts.length) return ''
  const first = parts[0].toLowerCase()
  if (first === 'account' || first === '_admin') return ''
  return first
}

if (import.meta.env.VITE_DEMO_MODE !== 'true') {
  const slug = resolveQueueSlugFromPath()
  if (slug) {
    axios.defaults.baseURL = `/${slug}`
  }
}

/** Set from App.jsx so 401 clears login UI */
export const authHandlers = {
  onUnauthorized: null
}

function shouldRedirectToMaintenance(err) {
  const data = err?.response?.data || {}
  return err?.response?.status === 503 && (data.maintenance === true || data.code === 'maintenance')
}

function redirectToMaintenancePage() {
  if (typeof window === 'undefined') return
  const path = window.location.pathname || ''
  if (path.endsWith('/maintenance.html')) return
  const returnTo = encodeURIComponent(`${window.location.pathname}${window.location.search}`)
  window.location.href = `/maintenance.html?return=${returnTo}`
}

axios.interceptors.response.use(
  (r) => r,
  (err) => {
    if (shouldRedirectToMaintenance(err)) {
      redirectToMaintenancePage()
      return Promise.reject(err)
    }
    if (err.response?.status !== 401) return Promise.reject(err)
    const url = err.config?.url || ''
    const base = err.config?.baseURL || ''
    const full = `${base}${url}`
    if (full.includes('/api/admin/login') || full.includes('/api/admin/session')) {
      return Promise.reject(err)
    }
    if (
      full.includes('/api/admin/') ||
      (full.includes('/api/config') && !full.includes('/public')) ||
      full.includes('/api/prequeue/') ||
      full.includes('/api/auth/disconnect')
    ) {
      authHandlers.onUnauthorized?.()
    }
    return Promise.reject(err)
  }
)

installDemoMock(axios)

export default axios