export const SETTINGS_TABS = [
  { id: 'spotify', label: 'Spotify', sections: ['credentials', 'queues'] },
  { id: 'linked-services', label: 'Linked services', sections: ['google', 'github'] },
  { id: 'security', label: 'Security', sections: ['password', 'totp', 'security-keys'] },
  { id: 'sessions', label: 'Sessions', sections: [] },
  { id: 'oauth', label: 'OAuth apps', sections: ['google', 'github', 'discord'] },
  { id: 'email', label: 'Email', sections: ['smtp'] },
  { id: 'host', label: 'Host', sections: ['server', 'startup'] },
  { id: 'accessibility', label: 'Accessibility', sections: ['display'] }
]

export const DEFAULT_SETTINGS_TAB = 'spotify'

export function findSettingsTab(id) {
  return SETTINGS_TABS.find((tab) => tab.id === id) || SETTINGS_TABS[0]
}

/** Normalize `p` and `s`, keeping any other query parameters. */
export function normalizeSettingsParams(search) {
  const params = new URLSearchParams(search)
  const tab = findSettingsTab(params.get('p'))
  params.set('p', tab.id)
  const s = params.get('s')
  if (s !== null && !tab.sections.includes(s)) params.delete('s')
  return params
}

/** Switch pages and drop the previous page's section and callback results. */
export function selectSettingsTab(search, id) {
  const params = new URLSearchParams(search)
  params.set('p', id)
  for (const key of ['s', 'connected', 'slug', 'linked', 'error']) params.delete(key)
  return params
}
