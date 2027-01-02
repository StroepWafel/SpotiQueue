/** Only allow instance admin pages on this origin as an external post-login destination. */
export function safeAdminReturn(value) {
  if (!value || typeof value !== 'string' || value.length > 2048) return null
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null
  const path = value.split(/[?#]/)[0]
  return /^\/[a-z0-9][a-z0-9-]{1,30}[a-z0-9]\/admin(\/[a-z0-9-]*)*\/?$/i.test(path) ? value : null
}

/** Only allow in-app account routes as a post-login destination. */
export function safeNext(next) {
  if (!next || typeof next !== 'string') return '/dashboard'
  if (!/^\/(dashboard|create|settings|updates)\/?(\?|$)/.test(next)) return '/dashboard'
  return next
}
