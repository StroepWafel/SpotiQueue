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

installDemoMock(axios)

export default axios
/** Path to a page inside the current queue, such as display or songs. */
export function queueHref(page = '') {
  const base = import.meta.env.VITE_DEMO_MODE === 'true'
    ? import.meta.env.BASE_URL.replace(/\/$/, '')
    : axios.defaults.baseURL || ''
  if (!page) return base || '/'
  return `${base}/${page}`
}

/** Current queue slug, or null in the static demo. */
export function getInstanceSlug() {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return null
  return resolveQueueSlugFromPath() || null
}

export const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

export function getDashboardUrl() {
  return '/account/dashboard'
}

export function getAccountUrl() {
  return '/account/settings'
}
