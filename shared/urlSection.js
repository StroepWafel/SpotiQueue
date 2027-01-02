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

/** The allowed section that contains `target`, found by its `{prefix}{section}` id. */
export function sectionFromTarget(target, allowed, prefix = '') {
  for (let el = target; el && el.nodeType === 1; el = el.parentElement) {
    if (el.id && el.id.startsWith(prefix)) {
      const section = el.id.slice(prefix.length)
      if (allowed.includes(section)) return section
    }
  }
  return ''
}

/** Report the stacked section a user clicks or focuses. Returns a cleanup function. */
export function trackSectionChoice(allowed, prefix, onChoose, root = document) {
  const handler = (event) => {
    const section = sectionFromTarget(event.target, allowed, prefix)
    if (section) onChoose(section)
  }
  root.addEventListener('click', handler, true)
  root.addEventListener('focusin', handler, true)
  return () => {
    root.removeEventListener('click', handler, true)
    root.removeEventListener('focusin', handler, true)
  }
}
