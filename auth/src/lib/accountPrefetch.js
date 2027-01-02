import api from './api'

const ENDPOINTS = {
  security: '/api/platform/totp/status',
  sessions: '/api/platform/sessions',
  'linked-services': '/api/platform/account/linked-services',
  spotify: '/api/platform/account/spotify/credentials'
}

const pending = new Map()
const taken = new Set()

function fetchTab(tabId) {
  return api.get(ENDPOINTS[tabId]).then(({ data }) => data)
}

function prefetchAccountTab(tabId) {
  if (!ENDPOINTS[tabId] || taken.has(tabId) || pending.has(tabId)) return Promise.resolve()
  const request = fetchTab(tabId)
  pending.set(tabId, request)
  return request.catch(() => {
    if (pending.get(tabId) === request) pending.delete(tabId)
  })
}

/** Use the prefetched response once, then fetch fresh data on later loads. */
export function takeAccountData(tabId) {
  taken.add(tabId)
  const request = pending.get(tabId)
  pending.delete(tabId)
  return request || fetchTab(tabId)
}

/** Fetch the active page first, then the others one at a time. */
export function prefetchAccountTabsInBackground(tabs, priorityTab) {
  pending.clear()
  taken.clear()
  const queue = tabs.map((t) => t.id).filter((id) => ENDPOINTS[id] && id !== priorityTab)
  let cancelled = false
  const idle = typeof requestIdleCallback === 'function'
    ? (cb) => requestIdleCallback(cb, { timeout: 800 })
    : (cb) => setTimeout(cb, 40)
  const runNext = () => {
    if (cancelled || !queue.length) return
    prefetchAccountTab(queue.shift()).finally(() => idle(runNext))
  }
  prefetchAccountTab(priorityTab).finally(() => idle(runNext))
  return () => {
    cancelled = true
    pending.clear()
    taken.clear()
  }
}
