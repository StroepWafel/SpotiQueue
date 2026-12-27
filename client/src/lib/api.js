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