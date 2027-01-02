/** Read and write the `p` page and `s` section query parameters. */
export function readUrlParam(name, search = window.location.search) {
  return new URLSearchParams(search).get(name) || ''
}

export function resolveUrlSection(value, allowed, fallback = '') {
  return allowed.includes(value) ? value : fallback
}

export function writeUrlParams(params) {
  const url = new URL(window.location.href)
  for (const [name, value] of Object.entries(params)) {
    if (value) url.searchParams.set(name, value)
    else url.searchParams.delete(name)
  }
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
}
