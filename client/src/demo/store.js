import { createInitialState } from './fixtures.js'

const STORAGE_KEY = 'spotiqueue.demo.v2'
let memory = null
let blocked = false

function storage() {
  if (blocked) return null
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** Read fresh from storage so the guest and admin tabs share one demo. */
export function loadStore() {
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    // Fall through to a new demo.
  }
  if (memory && !storage()) return structuredClone(memory)
  const state = createInitialState()
  saveStore(state)
  return state
}

export function saveStore(state) {
  memory = structuredClone(state)
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    blocked = true
  }
}

export function resetStore() {
  const state = createInitialState()
  saveStore(state)
  try { storage()?.removeItem('spotiqueue.queue.current.v1.demo') } catch { /* storage blocked */ }
  return state
}
