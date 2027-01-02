import axios from 'axios'

const api = axios.create({ withCredentials: true })

export const SESSION_EXPIRED_EVENT = 'spotiqueue:session-expired'

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && err.response?.data?.authenticated === false) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }
    return Promise.reject(err)
  }
)

export function apiError(err, fallback) {
  const data = err?.response?.data
  if (data && typeof data.error === 'string') return data.error
  if (err?.response?.status === 429) return 'Too many attempts. Wait a few minutes and try again.'
  if (err?.isAxiosError && !err.response) return 'Could not reach the server. Check that SpotiQueue is running.'
  return fallback
}

export function apiField(err) {
  return err?.response?.data?.field || null
}

export default api

export function getInstanceAdminUrl(slug) {
  return `/${String(slug || '').toLowerCase()}/admin`
}

export function getInstanceQueueUrl(slug) {
  return `/${String(slug || '').toLowerCase()}`
}
