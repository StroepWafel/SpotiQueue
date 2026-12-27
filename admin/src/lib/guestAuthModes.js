/** @typedef {'off' | 'required' | 'supplementary'} GuestAuthMode */

export const GUEST_AUTH_MODES = Object.freeze([
  { value: 'off', label: 'Off' },
  { value: 'required', label: 'Required' },
  { value: 'supplementary', label: 'One of' }
])

export function parseGuestAuthMode(raw) {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === 'true' || v === 'required') return 'required'
  if (v === 'supplementary' || v === 'optional') return 'supplementary'
  return 'off'
}

export function canonicalGuestAuthMode(raw) {
  return parseGuestAuthMode(raw)
}
