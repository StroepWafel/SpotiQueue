export const NEW_TAB_LINK_PROPS = { target: '_blank', rel: 'noopener noreferrer' }

/** True for HTTP(S) links that leave this install's origin. */
export function isOffSiteHref(href, host = globalThis.location?.host) {
  if (!href || typeof href !== 'string') return false
  const trimmed = href.trim()
  if (!/^https?:\/\//i.test(trimmed)) return false
  try {
    return new URL(trimmed).host !== host
  } catch {
    return true
  }
}

/** Spread onto `<a>` for third-party links. */
export function externalLinkProps(href, { openInNewTab = false } = {}) {
  return openInNewTab || isOffSiteHref(href) ? NEW_TAB_LINK_PROPS : {}
}

/** True when a click follows a link to another page of this install in the same tab. */
export function followsLocalLink(event) {
  if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  const link = event.target?.closest?.('a[href]')
  if (!link || (link.target && link.target !== '_self')) return false
  const href = link.getAttribute('href') || ''
  return href.startsWith('/') && !href.startsWith('//')
}
