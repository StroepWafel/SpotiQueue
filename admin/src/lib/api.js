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

export function getInstanceSlug() {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return 'demo'
  return resolveQueueSlugFromPath()
}

export function getDashboardUrl() {
  return '/account/dashboard'
}

export function getAccountUrl() {
  return '/account/settings'
}

/** Sign-in URL that returns to the given admin path afterwards. */
export function getLoginUrl(returnTo) {
  return returnTo ? `/account/login?admin=${encodeURIComponent(returnTo)}` : '/account/login'
}

export async function deleteOwnedInstance(slug, confirmSlug) {
  const normalized = String(slug || '').toLowerCase().trim()
  const confirm = String(confirmSlug || '').toLowerCase().trim()
  const { data } = await axios.delete(`/api/platform/instances/${encodeURIComponent(normalized)}`, {
    data: { confirmSlug: confirm }
  })
  return data
}

axios.interceptors.request.use((config) => {
  if (config.url?.startsWith('/api/platform')) config.baseURL = ''
  return config
})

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
    if (full.includes('/api/admin/session')) {
      return Promise.reject(err)
    }
    if (
      full.includes('/api/admin/') ||
      (full.includes('/api/config') && !full.includes('/public')) ||
      full.includes('/api/prequeue/') ||
      full.includes('/api/auth/')
    ) {
      authHandlers.onUnauthorized?.()
    }
    return Promise.reject(err)
  }
)

installDemoMock(axios)

export default axios