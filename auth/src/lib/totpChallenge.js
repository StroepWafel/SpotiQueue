const STORAGE_KEY = 'spotiqueue.totpChallenge'

function stores() {
  const out = []
  for (const name of ['sessionStorage', 'localStorage']) {
    try {
      if (window[name]) out.push(window[name])
    } catch {
      /* storage disabled */
    }
  }
  return out
}

export function storeTotpChallenge(token) {
  if (!token) return
  for (const store of stores()) {
    try { store.setItem(STORAGE_KEY, token) } catch { /* ignore */ }
  }
}

export function readTotpChallenge() {
  for (const store of stores()) {
    try {
      const value = store.getItem(STORAGE_KEY)
      if (value) return value
    } catch { /* ignore */ }
  }
  return ''
}

export function clearTotpChallenge() {
  for (const store of stores()) {
    try { store.removeItem(STORAGE_KEY) } catch { /* ignore */ }
  }
}
