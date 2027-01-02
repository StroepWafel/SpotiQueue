import { loadStore, saveStore, resetStore } from './store.js'
import {
  DEMO_GUEST_ID,
  DEMO_TRACKS,
  createDefaultConfig,
  demoLyrics,
  newDevice,
  normalizeTrackId,
  parseSpotifyUrl,
  trackById
} from './fixtures.js'
import { buildDemoStats } from './stats.js'
import { getPublicDonationFields } from '../../../shared/donation.js'
import { builtInThemeById, parseCustomThemes } from '../../../shared/queueThemes.js'

const PROVIDERS = ['google', 'github', 'discord']
const PROVIDER_LABELS = { google: 'Google', github: 'GitHub', discord: 'Discord' }
const CHARGED = ['success', 'declined', 'prequeue_declined']
const NOT_CONNECTED = 'The host has not connected Spotify to this queue yet.'
const DEMO_EMAIL = 'demo.guest@example.com'
const CONFIG_KEYS = new Set(Object.keys(createDefaultConfig()))
const RESERVED_SLUGS = new Set(['admin', 'login', 'api', 'www', 'account', 'dashboard', 'assets', 'static', 'forgot-password', 'reset-password', 'verify-email', 'queues', 'bigscreen', 'dash'])

let demoBase = '/'
/** Root path of the demo build, such as /SpotiQueue/. */
export function setDemoBase(base) {
  demoBase = base.replace(/\/?admin\/?$/, '/').replace(/\/?$/, '/')
}

class Reply {
  constructor(status, data) {
    this.status = status
    this.data = data
  }
}
const fail = (status, error, extra = {}) => { throw new Reply(status, { error, ...extra }) }
const nowSec = () => Math.floor(Date.now() / 1000)
const str = (v, max = 1024) => (typeof v === 'string' ? v.slice(0, max) : '')
const int = (v, fallback) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : fallback }
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const displayId = (id) => (String(id).length <= 16 ? String(id) : `${String(id).slice(0, 16)}…`)

function uuid() {
  const hex = () => Math.floor(Math.random() * 16).toString(16)
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, hex)
}

function origin() {
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
}
const guestUrl = () => `${origin()}${demoBase}`
const adminUrl = () => `${origin()}${demoBase}admin/`

function authMode(raw) {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === 'true' || v === 'required') return 'required'
  if (v === 'supplementary' || v === 'optional') return 'supplementary'
  return 'off'
}

function createApi(s) {
  const c = s.config
  const on = (key) => c[key] === 'true'
  const notOff = (key) => c[key] !== 'false'
  const guest = () => (s.devices[DEMO_GUEST_ID] ||= newDevice(DEMO_GUEST_ID))
  const device = (id) => s.devices[id] || fail(404, 'Device not found')
  const label = (id) => (id ? s.devices[id]?.username?.trim() || displayId(id) : null)
  const guestFields = (id) => ({ guest_label: label(id), display_id: id ? displayId(id) : null })
  const song = (id) => {
    const t = trackById(id)
    return { track_id: id, track_name: t?.name || null, artist_name: t?.artists || null, album_art: t?.album_art || null }
  }
  const requireSpotify = () => {
    if (!s.spotifyConnected) fail(503, NOT_CONNECTED, { spotify: { available: false, state: 'not_connected' } })
  }
  const requireTrack = (id) => {
    requireSpotify()
    return trackById(id) || fail(404, 'The demo only has its sample songs. Search for one of them.')
  }

  /* ---------- Config ---------- */
  const bump = () => {
    const growth = parseFloat(c.vote_bump_growth || '3.33')
    return {
      enabled: on('vote_bump_enabled'),
      firstThreshold: clamp(int(c.vote_bump_first_threshold || '3', 1), 1, 1000),
      growth: Number.isFinite(growth) ? Math.round(clamp(growth, 1.1, 100) * 10) / 10 : 3.3,
      maxSteps: clamp(int(c.vote_bump_max_steps || '3', 1), 1, 10)
    }
  }
  const preview = (b = bump()) => Array.from({ length: b.maxSteps }, (_, i) => ({
    votes: Math.round(b.firstThreshold * b.growth ** i), places: i + 1
  }))
  const steps = (score, b) => {
    let n = 0
    for (const row of preview(b)) {
      if (Math.abs(score) >= row.votes) n = row.places
      else break
    }
    return score >= 0 ? n : -n
  }
  const visible = (list) => {
    const v = c[list === 'deny' ? 'song_blacklist_visible' : 'song_whitelist_visible']
    return v != null ? v !== 'false' : notOff('song_lists_visible')
  }
  const requireUsername = () => on('require_username') || on('guest_whitelist_enabled')
  const oauthRequired = () => PROVIDERS.some((p) => authMode(c[`require_${p}_auth`]) !== 'off')
  const queueUrl = () => c.queue_url || guestUrl()

  const publicConfig = () => {
    const raw = parseFloat(c.lyrics_delay_seconds || '0')
    const delay = Number.isFinite(raw) ? Number((clamp(Math.round(raw / 0.2), -12, 12) * 0.2).toFixed(1)) : 0
    const theme = c.active_theme === 'spotiqueue'
      ? null
      : builtInThemeById(c.active_theme) || parseCustomThemes(c.custom_themes).find((t) => t.id === c.active_theme)
    return {
      prequeue_enabled: on('prequeue_enabled'),
      search_ui_enabled: notOff('search_ui_enabled'),
      url_input_enabled: notOff('url_input_enabled'),
      voting_enabled: on('voting_enabled'),
      voting_downvote_enabled: notOff('voting_downvote_enabled'),
      aura_enabled: on('aura_enabled'),
      lyrics_delay_seconds: delay,
      admin_panel_url: adminUrl(),
      rate_limit_redirect_to_admin: on('rate_limit_redirect_to_admin'),
      rate_limit_custom_message_enabled: on('rate_limit_custom_message_enabled'),
      rate_limit_custom_message: c.rate_limit_custom_message || '',
      queue_url: queueUrl(),
      queueing_enabled: notOff('queueing_enabled'),
      guest_whitelist_enabled: on('guest_whitelist_enabled'),
      song_whitelist_enabled: on('song_whitelist_enabled'),
      song_blacklist_enabled: notOff('song_blacklist_enabled'),
      song_whitelist_visible: visible('allow'),
      song_blacklist_visible: visible('deny'),
      song_lists_visible: visible('allow') || visible('deny'),
      song_requests_enabled: on('song_requests_enabled'),
      instance_slug: s.slug,
      instance_name: s.displayName || s.slug,
      theme: { enabled: !!theme, colors: theme?.colors || null },
      guest_show_queue_length_estimate: on('guest_show_queue_length_estimate'),
      guest_show_song_time_until: on('guest_show_song_time_until'),
      bigscreen_show_queue_length_estimate: on('bigscreen_show_queue_length_estimate'),
      bigscreen_show_song_time_until: on('bigscreen_show_song_time_until'),
      ...getPublicDonationFields()
    }
  }

  const validate = (key, value) => {
    if (!CONFIG_KEYS.has(key)) fail(400, 'Unknown config key.', { code: 'unknown_config_key' })
    const range = (min, max, name, code, parse = parseInt) => {
      const n = parse(value, 10)
      if (!Number.isFinite(n) || n < min || n > max) fail(400, `${name} must be between ${min} and ${max}.`, { code })
    }
    if (key === 'vote_bump_first_threshold') range(1, 1000, 'First threshold', 'invalid_vote_bump_first_threshold')
    if (key === 'vote_bump_growth') range(1.1, 100, 'Growth', 'invalid_vote_bump_growth', parseFloat)
    if (key === 'vote_bump_max_steps') range(1, 10, 'Max steps', 'invalid_vote_bump_max_steps')
    if (PROVIDERS.some((p) => key === `require_${p}_auth`)) {
      if (!['off', 'required', 'supplementary', 'true', 'false'].includes(value.trim().toLowerCase())) {
        fail(400, 'Use off, required, or supplementary.', { code: 'invalid_guest_auth_mode' })
      }
    }
    if (key === 'active_theme' && value.trim() && !/^[a-z0-9-]{1,64}$/.test(value.trim())) {
      fail(400, 'Theme id must be lowercase letters, numbers, and dashes.', { code: 'active_theme_invalid' })
    }
    if (key === 'custom_themes' && value.trim()) {
      let parsed
      try { parsed = JSON.parse(value) } catch { fail(400, 'Custom themes must be valid JSON.', { code: 'custom_themes_invalid' }) }
      if (!Array.isArray(parsed)) fail(400, 'Custom themes must be a JSON array.', { code: 'custom_themes_invalid' })
      if (parsed.length > 20) fail(400, 'Maximum 20 custom themes per queue.', { code: 'custom_themes_invalid' })
    }
    if (key === 'queue_url' && value.trim()) {
      const v = value.trim()
      if (v.length > 512) fail(400, 'Queue URL must be at most 512 characters.', { code: 'queue_url_too_long' })
      if (v.startsWith('/')) {
        if (!/^\/[a-z0-9-]+(\/.*)?$/i.test(v) || v.includes('\\')) fail(400, 'Queue URL path must look like /your-queue-slug.', { code: 'queue_url_invalid' })
        return
      }
      let url
      try { url = new URL(v) } catch { fail(400, 'Queue URL must be a valid https link or a guest queue path.', { code: 'queue_url_invalid' }) }
      if (!['http:', 'https:'].includes(url.protocol)) fail(400, 'Queue URL must use https.', { code: 'queue_url_invalid' })
      if (url.hostname !== new URL(origin()).hostname) fail(400, 'Queue URL must point to this SpotiQueue site.', { code: 'queue_url_invalid' })
    }
  }
  const saveConfig = (updates) => {
    const next = {}
    for (const [key, raw] of Object.entries(updates)) {
      if (raw !== null && typeof raw === 'object') fail(400, 'Config values must be strings.', { code: 'invalid_config_value' })
      const value = raw === null ? '' : String(raw)
      validate(key, value)
      next[key] = value
    }
    if (next.guest_whitelist_enabled === 'true') next.require_username = 'true'
    if (next.require_username === 'false' && next.guest_whitelist_enabled === undefined && on('guest_whitelist_enabled')) {
      fail(400, 'Require username cannot be turned off while guest allowlist is on.', { code: 'guest_allowlist_requires_username' })
    }
    Object.assign(c, next)
    return next
  }

  /* ---------- Guest access ---------- */
  const auth = () => {
    const d = guest()
    const mode = Object.fromEntries(PROVIDERS.map((p) => [p, authMode(c[`require_${p}_auth`])]))
    const missing = PROVIDERS.filter((p) => mode[p] === 'required' && !d[`${p}_id`])
    const tier = PROVIDERS.filter((p) => mode[p] === 'supplementary')
    const choice = !missing.length && tier.length > 0 && !tier.some((p) => d[`${p}_id`])
    const fields = { requires_supplementary_choice: choice }
    for (const p of PROVIDERS) {
      fields[`requires_${p}_auth`] = missing.includes(p)
      fields[`optional_${p}_auth`] = choice && tier.includes(p)
      fields[`${p}_oauth_configured`] = true
    }
    return { fields, missing, choice, allowed: !missing.length && !choice }
  }
  const allowlisted = () => !on('guest_whitelist_enabled') || s.allowlist.some((e) =>
    e.fingerprint_id === DEMO_GUEST_ID || (e.allowed_email === DEMO_EMAIL && PROVIDERS.some((p) => guest()[`${p}_id`])))
  const whitelistFields = () => {
    const enabled = on('guest_whitelist_enabled')
    const allowed = allowlisted()
    return { guest_whitelist_enabled: enabled, guest_allowlisted: allowed, guest_whitelist_blocked_reason: allowed ? null : 'not_allowlisted' }
  }
  const requireGuestAccess = () => {
    const a = auth()
    if (a.missing.length) fail(401, `${a.missing.map((p) => PROVIDER_LABELS[p]).join(' and ')} authentication required.`, a.fields)
    if (a.choice) fail(401, 'Sign in with at least one optional provider to continue.', a.fields)
    if (!allowlisted()) fail(403, 'This queue is invite-only. Ask the host to allow your device.', { code: 'guest_not_allowlisted' })
  }
  const pendingAccess = (id) => s.accessRequests.find((r) => r.fingerprint_id === id && r.status === 'pending')

  /* ---------- Queue engine ---------- */
  const scores = () => {
    const map = {}
    for (const v of s.votes) if (v.queue_item_id) map[v.queue_item_id] = (map[v.queue_item_id] || 0) + v.direction
    return map
  }
  const upcoming = () => {
    const b = bump()
    const sc = scores()
    const key = (i) => i.home_position - (b.enabled ? steps(sc[i.id] || 0, b) : 0)
    return [...s.queue].sort((x, y) => key(x) - key(y) || x.home_position - y.home_position || x.created_at - y.created_at)
  }
  const finish = (status) => s.history.push({ status, at: nowSec() })
  const removeItem = (item) => {
    s.queue = s.queue.filter((i) => i.id !== item.id)
    finish('removed')
  }
  const insertItem = (trackId, fingerprintId) => {
    if (s.queue.some((i) => i.track_id === trackId) || (s.playing?.queue_item_id && s.playing.track_id === trackId)) {
      fail(409, 'This song is already in the queue.')
    }
    const item = {
      id: uuid(), track_id: trackId, fingerprint_id: fingerprintId,
      home_position: Math.max(0, ...s.queue.map((i) => i.home_position)) + 1, created_at: Date.now()
    }
    s.queue.push(item)
    return item
  }
  const progress = () => {
    const p = s.playing
    if (!p) return 0
    return p.progress_ms + (p.is_playing ? Math.max(0, Date.now() - p.at) : 0)
  }
  const setPlayback = (patch) => {
    s.playing = { ...s.playing, progress_ms: progress(), at: Date.now(), ...patch }
  }
  const advance = (status, at = Date.now()) => {
    if (s.playing?.queue_item_id) finish(status)
    const next = upcoming()[0]
    if (next) {
      s.queue = s.queue.filter((i) => i.id !== next.id)
      s.playing = { track_id: next.track_id, queue_item_id: next.id, fingerprint_id: next.fingerprint_id, progress_ms: 0, at, is_playing: true }
    } else if (s.spotifyTail.length) {
      s.playing = { track_id: s.spotifyTail.shift(), queue_item_id: null, fingerprint_id: null, progress_ms: 0, at, is_playing: true }
    } else {
      s.playing = null
    }
  }
  const tick = () => {
    const now = Date.now()
    const away = now - (s.lastSeen || now)
    // Keep the sample queue for the next visit.
    if (away > 120000 && s.playing?.is_playing) s.playing.at += away
    s.lastSeen = now
    while (s.playing?.is_playing) {
      const duration = trackById(s.playing.track_id).duration_ms
      const over = progress() - duration
      if (over < 0) break
      advance('played', Date.now() - over)
    }
  }
  const nowPlaying = () => {
    const p = s.playing
    if (!p || !s.spotifyConnected) return null
    const { explicit: _e, ...t } = trackById(p.track_id)
    return { ...t, progress_ms: Math.round(progress()), progress_read_at: Date.now(), is_playing: p.is_playing }
  }
  const queuePayload = (admin) => {
    const b = bump()
    const sc = scores()
    const rows = upcoming().map((i, index) => {
      const t = trackById(i.track_id)
      const score = sc[i.id] || 0
      return {
        id: t.id, name: t.name, artists: t.artists, album_art: t.album_art, duration_ms: t.duration_ms, uri: t.uri,
        queue_item_id: i.id,
        is_mine: !admin && i.fingerprint_id === DEMO_GUEST_ID,
        ...(admin ? { fingerprint_id: i.fingerprint_id, ...guestFields(i.fingerprint_id) } : {}),
        status: 'pending', home_position: i.home_position, position: index + 1, source: 'spotiqueue',
        starting_soon: false, votable: true, vote_score: score, vote_steps: b.enabled ? steps(score, b) : 0
      }
    })
    const np = nowPlaying()
    const owned = new Set([...rows.map((r) => r.id), np?.id])
    const tail = (s.spotifyConnected ? s.spotifyTail : []).filter((id) => !owned.has(id)).slice(0, 10).map((id, i) => ({
      ...trackById(id), source: 'spotify', queue_item_id: null, votable: false, position: rows.length + i + 1
    }))
    const local = s.playing?.queue_item_id
    return {
      spotify: s.spotifyConnected
        ? { available: true, state: 'ready', message: null }
        : { available: false, state: 'not_connected', message: NOT_CONNECTED },
      currently_playing: np && { ...np, source: local ? 'spotiqueue' : 'spotify', queue_item_id: local || null, votable: !!local },
      queue: [...rows, ...tail],
      spotiqueue_count: rows.length,
      vote_bump: b.enabled ? { ...b, preview: preview(b) } : { enabled: false }
    }
  }
  const adminQueue = () => ({ success: true, server_time: Date.now(), ...queuePayload(true), vote_bump_settings: { ...bump(), preview: preview() } })
  const pendingItem = (id, message = 'Queue item not found or not pending') => s.queue.find((i) => i.id === id) || fail(404, message)

  /* ---------- Cooldowns ---------- */
  const cooldownDuration = () => int(c.cooldown_duration || '300', 300)
  const budget = () => Math.max(1, int(c.songs_before_cooldown || '1', 1))
  const recentCharges = (id) => s.attempts.filter((a) => a.fingerprint_id === id && CHARGED.includes(a.status) && a.timestamp > nowSec() - cooldownDuration()).length
  const charge = (id, track, status, error = null, queueItemId = null) => {
    s.attempts.push({
      id: (s.attempts.at(-1)?.id || 0) + 1, fingerprint_id: id, track_id: track?.id || null, track_name: track?.name || null,
      artist_name: track?.artists || null, status, error_message: error, timestamp: nowSec(), queue_item_id: queueItemId
    })
    const d = s.devices[id]
    if (d) d.last_queue_attempt = nowSec()
  }
  const applyCooldown = (id) => {
    const d = s.devices[id]
    if (d && on('fingerprinting_enabled') && recentCharges(id) >= budget()) d.cooldown_expires = nowSec() + cooldownDuration()
  }
  const forceCooldown = (id) => {
    if (!id) fail(400, 'No device on this request')
    device(id).cooldown_expires = nowSec() + cooldownDuration()
    return { success: true, message: 'Cooldown started', cooldown_remaining: cooldownDuration() }
  }
  const blockDevice = (id) => {
    if (!id) fail(400, 'No device on this request')
    if (s.devices[id]) s.devices[id].status = 'blocked'
    return { success: true, message: 'Device blocked' }
  }

  /* ---------- Song lists ---------- */
  const inList = (list, id) => s.songs.some((e) => e.list === list && e.track_id === id)
  const banned = (id) => notOff('song_blacklist_enabled') && inList('deny', id)
  const addEntry = (list, id, source = 'manual', playlistId = null) => {
    if (s.songs.some((e) => e.list === list && e.track_id === id && e.source === source && e.playlist_id === playlistId)) return false
    s.songs.push({ list, track_id: id, source, playlist_id: playlistId, created_at: nowSec() })
    return true
  }
  const banTrack = (id) => {
    addEntry('deny', id)
    return { success: true, message: `Banned: ${trackById(id)?.name || 'track'}` }
  }
  const matches = (t, q) => {
    const needle = q.trim().toLowerCase()
    return t.name.toLowerCase().includes(needle) || t.artists.toLowerCase().includes(needle) || t.id === normalizeTrackId(q)
  }
  const search = (query, limit = 10) => {
    if (typeof query !== 'string' || !query.trim()) fail(400, 'Search query required')
    requireSpotify()
    return DEMO_TRACKS.filter((t) => matches(t, query) || t.album.toLowerCase().includes(query.trim().toLowerCase())).slice(0, limit)
  }
  const status = (id) => ({ whitelisted: inList('allow', id), banned: inList('deny', id) })
  const paginate = (rows, query, max) => {
    const page = Math.max(1, int(query.page, 1))
    const limit = clamp(int(query.limit, 50) || 50, 1, max)
    return { entries: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, has_more: page * limit < rows.length }
  }
  const listEntries = (list, query, max) => {
    const q = str(query.q).trim()
    const ids = [...new Set(s.songs.filter((e) => e.list === list).map((e) => e.track_id))]
    const rows = ids.filter((id) => !q || matches(trackById(id), q)).map((id) => {
      const own = s.songs.filter((e) => e.list === list && e.track_id === id)
      return {
        ...song(id),
        manual: own.some((e) => e.source === 'manual'),
        request: own.some((e) => e.source === 'request'),
        playlists: [...new Set(own.map((e) => s.playlists.find((p) => p.id === e.playlist_id)?.playlist_name).filter(Boolean))].sort().join(', '),
        last_added: Math.max(...own.map((e) => e.created_at)),
        in_other_list: inList(list === 'allow' ? 'deny' : 'allow', id)
      }
    }).sort((a, b) => b.last_added - a.last_added || a.track_id.localeCompare(b.track_id))
    return paginate(rows, query, max)
  }
  const playlist = (id) => s.playlists.find((p) => p.id === id) || fail(404, 'Playlist not found')
  const playlistRow = ({ tracks: _t, ...row }) => row
  const syncPlaylist = (p) => {
    s.songs = s.songs.filter((e) => e.playlist_id !== p.id)
    for (const id of p.tracks) addEntry(p.list_type, id, 'playlist', p.id)
    p.last_synced_at = nowSec()
    return p.tracks.length
  }
  const songRequest = (id) => {
    const r = s.songRequests.find((x) => x.id === id) || fail(404, 'Request not found')
    if (r.status !== 'pending') fail(400, 'Request already processed')
    return r
  }

  const readTrackId = (body, missing = 'Track ID or URL required') => {
    let id = normalizeTrackId(body.track_id)
    if (!id && body.track_url) id = parseSpotifyUrl(body.track_url) || fail(400, 'Invalid Spotify URL.')
    return id || fail(400, missing)
  }
  const checkListRules = (id) => {
    if (on('song_whitelist_enabled') && !inList('allow', id)) {
      fail(403, 'This song is not on the whitelist. Ask the host to whitelist it.', { code: 'not_whitelisted' })
    }
    if (banned(id)) fail(403, 'This song is not allowed.', { code: 'track_banned' })
    const t = requireTrack(id)
    const max = int(c.max_song_duration || '0', 0)
    if (max > 0 && t.duration_ms > max * 1000) fail(403, 'Song is too long.')
    return t
  }
  const requireQueueing = () => { if (!notOff('queueing_enabled')) fail(503, 'Queueing is currently disabled.') }

  /* ---------- Allowlist ---------- */
  const allowEntries = () => [...s.allowlist].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((e) => {
    const d = s.devices[e.fingerprint_id]
    return {
      id: e.id, fingerprint_id: e.fingerprint_id, guest_identity_id: d?.guest_identity_id || null,
      allowed_email: e.allowed_email || null, note: e.note || null, created_at: e.created_at,
      allowed_google_id: d?.google_id || null, allowed_github_id: d?.github_id || null, allowed_discord_id: d?.discord_id || null,
      provider_account: d?.github_id ? `GitHub ID ${d.github_id}` : d?.google_id ? `Google ID ${d.google_id}` : d?.discord_id ? `Discord ID ${d.discord_id}` : null,
      fingerprint_username: d?.username || null,
      google_username: d?.google_username || null, github_username: d?.github_username || null, discord_username: d?.discord_username || null,
      verified_email: d?.guest_identity_id ? DEMO_EMAIL : null,
      display_id: e.fingerprint_id ? displayId(e.fingerprint_id) : null,
      label: e.allowed_email || label(e.fingerprint_id) || 'Guest'
    }
  })
  const addAllow = (fingerprintId, email = null, note = null) => {
    if (s.allowlist.some((e) => (fingerprintId && e.fingerprint_id === fingerprintId) || (email && e.allowed_email === email))) return false
    s.allowlist.push({ id: uuid(), fingerprint_id: fingerprintId, allowed_email: email, note, created_at: new Date().toISOString() })
    return true
  }
  const accessRequests = (st = 'pending') => s.accessRequests.filter((r) => r.status === st)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((r) => ({
      ...r, guest_identity_id: s.devices[r.fingerprint_id]?.guest_identity_id || null,
      fingerprint_username: s.devices[r.fingerprint_id]?.username || null,
      display_id: displayId(r.fingerprint_id), label: label(r.fingerprint_id)
    }))
  const resolveAccess = (id, st) => {
    const r = s.accessRequests.find((x) => x.id === id && x.status === 'pending') || fail(404, 'Pending request not found.')
    r.status = st
    r.resolved_at = new Date().toISOString()
    return r
  }

  const prequeue = (id) => s.prequeue.find((p) => p.id === id) || fail(404, 'Prequeue entry not found')
  const pendingPrequeue = (id) => {
    const p = prequeue(id)
    if (p.status !== 'pending') fail(400, 'Track already processed')
    return p
  }
  const declineIfPending = (p) => { if (p.status === 'pending') p.status = 'declined' }

  const confirmSlug = (body) => {
    const given = str(body.confirmSlug, 128).toLowerCase().trim()
    if (given !== s.slug && given !== 'demo') fail(400, 'Type the queue slug to confirm.')
  }
  const redirectUri = () => `${origin()}/api/platform/account/spotify/callback`

  const routes = [
    ['GET', '/api/config/public', publicConfig],
    ['GET', '/api/config', () => ({ config: { ...c }, vote_bump_preview: preview() })],
    ['PUT', '/api/config', ({ body }) => {
      if (Array.isArray(body)) fail(400, 'Config object required')
      saveConfig(body)
      return { success: true, config: { ...c } }
    }],
    ['GET', '/api/config/:key', ({ params }) => {
      if (c[params.key] == null) fail(404, 'Config key not found')
      return { key: params.key, value: c[params.key] }
    }],
    ['PUT', '/api/config/:key', ({ params, body }) => {
      if (body.value === undefined) fail(400, 'Value required')
      const next = saveConfig({ [params.key]: body.value })
      return { success: true, key: params.key, value: next[params.key] }
    }],

    ['POST', '/api/fingerprint/generate', ({ body }) => {
      let username = null
      if (body.username != null && body.username !== '') {
        if (typeof body.username !== 'string') fail(400, 'Username must be text.')
        username = body.username.replace(/[\u0000-\u001F\u007F]/g, '').trim()
        if (!username) fail(400, 'Username cannot be empty.')
        if (username.length > 50) fail(400, 'Username must be at most 50 characters.')
      }
      const d = guest()
      if (d.status === 'blocked') fail(403, 'Device is blocked from queueing songs.')
      if (username && !d.username) d.username = username
      const a = auth()
      const w = whitelistFields()
      return {
        ready: true, username: d.username,
        requires_username: requireUsername() && a.allowed && !d.username,
        ...a.fields, guest_authenticated: a.allowed, ...w,
        guest_whitelist_request_pending: !w.guest_allowlisted && !!pendingAccess(d.id)
      }
    }],
    ['POST', '/api/fingerprint/validate', () => {
      const d = guest()
      if (d.status === 'blocked') fail(403, 'Device is blocked from queueing songs.')
      if (on('fingerprinting_enabled') && d.cooldown_expires > nowSec()) {
        fail(429, 'Please wait before queueing another song!', { cooldown_remaining: d.cooldown_expires - nowSec() })
      }
      if (requireUsername() && auth().allowed && !d.username) fail(400, 'Username is required', { requires_username: true })
      return { valid: true, username: d.username || null, cooldown_remaining: 0, ...whitelistFields() }
    }],
    ['POST', '/api/fingerprint/whitelist-request', ({ body }) => {
      if (!on('guest_whitelist_enabled')) fail(400, 'Invite-only mode is not enabled for this queue.')
      if (allowlisted()) fail(400, 'You already have access to this queue.')
      const already = !!pendingAccess(DEMO_GUEST_ID)
      if (!already) {
        s.accessRequests.push({
          id: uuid(), fingerprint_id: DEMO_GUEST_ID, message: str(body.message).trim().slice(0, 300) || null,
          status: 'pending', created_at: new Date().toISOString(), resolved_at: null
        })
      }
      return {
        success: true, pending: true, already_pending: already,
        message: already ? 'Your access request is already waiting for the host.' : 'Access request sent. The host can approve it from the Whitelist tab.'
      }
    }],
    ...PROVIDERS.map((p) => ['GET', `/api/${p}/login`, () => {
      const d = guest()
      d[`${p}_id`] = `demo-${p}`
      d[`${p}_username`] = 'Demo guest'
      d.guest_identity_id ||= uuid()
      return { authUrl: `${guestUrl()}?${p}_auth=success` }
    }]),

    ['GET', '/api/now-playing', () => {
      const track = nowPlaying()
      return { track: track && { ...track, lyrics: demoLyrics(track.duration_ms) }, server_time: Date.now() }
    }],
    ['GET', '/api/queue/current', () => (s.spotifyConnected
      ? queuePayload(false)
      : { currently_playing: null, queue: [], spotify: { available: false, state: 'not_connected', message: NOT_CONNECTED } })],
    ['POST', '/api/queue/search', ({ body }) => {
      requireQueueing()
      requireGuestAccess()
      if (typeof body.query !== 'string' || !body.query.trim()) fail(400, 'Search query required')
      const tracks = on('song_whitelist_enabled')
        ? DEMO_TRACKS.filter((t) => inList('allow', t.id) && matches(t, body.query)).slice(0, 10)
        : search(body.query).filter((t) => !(on('ban_explicit') && t.explicit))
      return { tracks: tracks.filter((t) => !banned(t.id)) }
    }],
    ['POST', '/api/queue/add', ({ body }) => {
      requireQueueing()
      requireGuestAccess()
      const d = guest()
      if (requireUsername() && !d.username) fail(400, 'Username is required. Please refresh the page and enter your username.')
      if (d.status === 'blocked') {
        charge(d.id, null, 'blocked', 'Device blocked')
        fail(403, 'This device is blocked from queueing songs.')
      }
      if (on('fingerprinting_enabled')) {
        if (d.cooldown_expires > nowSec()) fail(429, 'Please wait before queueing another song!', { cooldown_remaining: d.cooldown_expires - nowSec() })
        if (recentCharges(d.id) >= budget()) {
          d.cooldown_expires = nowSec() + cooldownDuration()
          fail(429, `You've reached the limit of ${budget()} song${budget() > 1 ? 's' : ''} before cooldown. Please wait!`, { cooldown_remaining: cooldownDuration() })
        }
      }
      const t = checkListRules(readTrackId(body))
      if (on('ban_explicit') && t.explicit) fail(403, 'Explicit songs are not allowed.')
      const item = insertItem(t.id, d.id)
      charge(d.id, t, 'success', null, item.id)
      applyCooldown(d.id)
      if (!s.playing) advance('played')
      return { success: true, pending: false, message: `Queued: ${t.name} - ${t.artists}`, track: t, queue_item_id: item.id }
    }],
    ['POST', '/api/queue/undo', ({ body }) => {
      if (!notOff('queue_undo_enabled')) fail(503, 'Undo is currently disabled.')
      const max = Math.max(1, int(c.queue_undo_max_songs || '1', 1))
      const own = s.queue.filter((i) => i.fingerprint_id === DEMO_GUEST_ID).sort((a, b) => b.created_at - a.created_at).slice(0, max)
      if (!own.length) fail(404, 'No songs available to undo.')
      const target = body.queue_item_id ? own.find((i) => i.id === body.queue_item_id) : own[0]
      if (!target) fail(403, 'That song cannot be undone right now.')
      removeItem(target)
      s.attempts = s.attempts.filter((a) => !(a.queue_item_id === target.id && a.status === 'success'))
      const d = guest()
      if (recentCharges(d.id) < budget() && d.cooldown_expires > nowSec()) d.cooldown_expires = null
      return { success: true, message: `Removed: ${trackById(target.track_id).name}`, queue_item_id: target.id }
    }],
    ['POST', '/api/queue/vote', ({ body }) => {
      if (!on('voting_enabled')) fail(503, 'Voting is currently disabled.')
      if (!body.queue_item_id && !body.track_id) fail(400, 'Queue item (or track) and fingerprint required')
      const direction = body.direction === -1 ? -1 : 1
      if (direction === -1 && !notOff('voting_downvote_enabled')) fail(400, 'Downvotes are disabled.')
      requireGuestAccess()
      const active = [...s.queue]
      if (s.playing?.queue_item_id) active.push({ ...s.playing, id: s.playing.queue_item_id })
      const item = active.find((i) => (body.queue_item_id ? i.id === body.queue_item_id : i.track_id === body.track_id))
      if (!item) fail(400, 'Voting is only available for songs in the SpotiQueue list.')
      if (item.fingerprint_id === DEMO_GUEST_ID) fail(400, 'You cannot vote on your own song.')
      const existing = s.votes.find((v) => v.queue_item_id === item.id && v.fingerprint_id === DEMO_GUEST_ID)
      let userVote = direction
      if (existing?.direction === direction) {
        s.votes = s.votes.filter((v) => v !== existing)
        userVote = null
      } else if (existing) existing.direction = direction
      else s.votes.push({ queue_item_id: item.id, track_id: item.track_id, fingerprint_id: DEMO_GUEST_ID, direction, at: nowSec() })
      const votes = scores()[item.id] || 0
      return { userVote, votes, queue_item_id: item.id, votesByQueueItem: { [item.id]: votes } }
    }],
    ['GET', '/api/queue/votes', () => {
      if (!on('voting_enabled')) return { votes: {}, userVotes: {}, enabled: false, downvoteEnabled: false }
      const userVotes = {}
      for (const v of s.votes) if (v.fingerprint_id === DEMO_GUEST_ID) userVotes[v.queue_item_id] = v.direction
      return { votes: scores(), userVotes, enabled: true, downvoteEnabled: notOff('voting_downvote_enabled'), by: 'queue_item_id' }
    }],

    ['POST', '/api/prequeue/submit', ({ body }) => {
      requireQueueing()
      if (!on('prequeue_enabled')) fail(503, 'Prequeue is currently disabled.')
      requireGuestAccess()
      if (requireUsername() && !guest().username) fail(400, 'Username is required.')
      const t = checkListRules(readTrackId(body, 'Missing track ID or URL'))
      if (s.queue.some((i) => i.track_id === t.id) || (s.playing?.queue_item_id && s.playing.track_id === t.id)) fail(409, 'This song is already in the queue.')
      if (s.prequeue.some((p) => p.track_id === t.id && p.status === 'pending')) fail(409, 'This song is already pending approval.')
      const id = uuid()
      s.prequeue.push({ id, fingerprint_id: DEMO_GUEST_ID, track_id: t.id, status: 'pending', created_at: nowSec() })
      return { success: true, prequeue_id: id, message: 'Track submitted for approval' }
    }],
    ['GET', '/api/prequeue/pending', () => ({
      pending: s.prequeue.filter((p) => p.status === 'pending').sort((a, b) => b.created_at - a.created_at)
        .map((p) => ({ ...p, ...song(p.track_id), approved_by: null, ...guestFields(p.fingerprint_id) }))
    })],
    ['POST', '/api/prequeue/approve/:id', ({ params }) => {
      const p = pendingPrequeue(params.id)
      if (on('song_whitelist_enabled') && !inList('allow', p.track_id)) {
        fail(403, 'This song is not on the allowed list. Add it to the allowlist first.', { code: 'not_whitelisted' })
      }
      if (banned(p.track_id)) fail(403, 'This song is not allowed.', { code: 'track_banned' })
      const t = requireTrack(p.track_id)
      const item = insertItem(t.id, p.fingerprint_id)
      p.status = 'approved'
      charge(p.fingerprint_id, t, 'success', null, item.id)
      applyCooldown(p.fingerprint_id)
      if (!s.playing) advance('played')
      return { success: true, message: `Approved: ${t.name}` }
    }],
    ['POST', '/api/prequeue/decline/:id', ({ params }) => {
      const p = pendingPrequeue(params.id)
      const t = trackById(p.track_id)
      p.status = 'declined'
      charge(p.fingerprint_id, t, 'prequeue_declined')
      applyCooldown(p.fingerprint_id)
      return { success: true, message: `Declined: ${t.name}` }
    }],
    ['POST', '/api/prequeue/:id/ban-track', ({ params }) => {
      const p = prequeue(params.id)
      declineIfPending(p)
      return banTrack(p.track_id)
    }],
    ['POST', '/api/prequeue/:id/block-device', ({ params }) => {
      const p = prequeue(params.id)
      const result = blockDevice(p.fingerprint_id)
      declineIfPending(p)
      return result
    }],
    ['POST', '/api/prequeue/:id/force-cooldown', ({ params }) => forceCooldown(prequeue(params.id).fingerprint_id)],

    ['GET', '/api/songs', ({ query }) => {
      const list = query.list === 'deny' ? 'deny' : 'allow'
      if (!visible('allow') && !visible('deny')) fail(403, 'Song lists are not available for this queue.', { code: 'song_lists_hidden' })
      if (!visible(list)) fail(403, 'This song list is not available for guests.', { code: 'song_list_hidden' })
      const page = listEntries(list, query, 100)
      return { ...page, entries: page.entries.map((e) => song(e.track_id)) }
    }],
    ['POST', '/api/songs/search', ({ body }) => ({ tracks: search(body.query) })],
    ['POST', '/api/songs/requests', ({ body }) => {
      if (!on('song_requests_enabled')) fail(403, 'Song requests are not enabled for this queue.', { code: 'requests_disabled' })
      const id = str(body.track_id).trim() || parseSpotifyUrl(body.track_url) || fail(400, 'Track ID or URL required')
      if (!s.spotifyConnected || !trackById(id)) fail(400, 'Could not find that song on Spotify.')
      if (s.songRequests.some((r) => r.track_id === id && r.status === 'pending' && r.fingerprint_id === DEMO_GUEST_ID)) fail(409, 'This song was already requested.')
      s.songRequests.push({ id: uuid(), track_id: id, status: 'pending', fingerprint_id: DEMO_GUEST_ID, requested_by: guest().username || null, created_at: nowSec(), resolved_at: null })
      return { success: true, message: 'Song request sent. The host will review it.' }
    }],

    ['GET', '/api/auth/status', () => ({
      connected: s.spotifyConnected,
      spotify_user_id: s.spotifyConnected ? 'demo-host' : null,
      spotify_display_name: s.spotifyConnected ? 'Demo host' : null,
      has_client_credentials: true, redirectUri: redirectUri(), redirectFallbackFrom: null
    })],
    ['GET', '/api/auth/authorize', () => {
      s.spotifyConnected = true
      return { authUrl: `${adminUrl()}?p=spotify&connected=1`, redirectUri: redirectUri(), redirectFallbackFrom: null }
    }],
    ['POST', '/api/auth/disconnect', () => { s.spotifyConnected = false; return { success: true } }],

    ['GET', '/api/admin/session', () => ({
      authenticated: true, authMethod: 'platform', signedIn: true,
      user: { email: 'host@example.com', role: 'platform_admin', theme: 'system', compactMode: false },
      instance: { slug: s.slug, displayName: s.displayName || s.slug, spotifyConnected: s.spotifyConnected }
    })],
    ['POST', '/api/admin/logout', () => ({ success: true })],
    ['GET', '/api/admin/client-url', () => ({ url: queueUrl() })],
    ['GET', '/api/admin/stats', ({ query }) => buildDemoStats(s, query.range, displayId)],
    ['GET', '/api/admin/pending-counts', () => {
      const count = (rows) => rows.filter((r) => r.status === 'pending').length
      return { guest_song_requests: count(s.songRequests), prequeue: count(s.prequeue), guest_whitelist_requests: count(s.accessRequests) }
    }],

    ['GET', '/api/admin/queue', adminQueue],
    ['POST', '/api/admin/queue/reorder', ({ body }) => {
      const ids = body.ordered_ids
      if (!Array.isArray(ids) || !ids.length || ids.length > 1000) fail(400, 'ordered_ids required')
      ids.forEach((id, i) => {
        const item = s.queue.find((q) => q.id === id)
        if (item) item.home_position = i + 1
      })
      return { success: true }
    }],
    ['DELETE', '/api/admin/queue/items/:id', ({ params }) => {
      const item = pendingItem(params.id, 'Item not found or not removable')
      removeItem(item)
      return { success: true, message: `Removed: ${trackById(item.track_id).name}` }
    }],
    ['POST', '/api/admin/queue/items/:id/ban-track', ({ params }) => banTrack(pendingItem(params.id).track_id)],
    ['POST', '/api/admin/queue/items/:id/block-device', ({ params }) => blockDevice(pendingItem(params.id).fingerprint_id)],
    ['POST', '/api/admin/queue/items/:id/force-cooldown', ({ params }) => forceCooldown(pendingItem(params.id, 'Queue item not found or not removable').fingerprint_id)],
    ['POST', '/api/admin/queue/clear', () => {
      for (const item of [...s.queue]) removeItem(item)
      return { success: true, message: 'Upcoming cleared' }
    }],
    ['POST', '/api/admin/queue/skip', () => {
      requireSpotify()
      advance('skipped')
      return adminQueue()
    }],
    ['POST', '/api/admin/queue/pause', () => {
      requireSpotify()
      if (s.playing) setPlayback({ is_playing: false })
      return { success: true }
    }],
    ['POST', '/api/admin/queue/play', () => {
      requireSpotify()
      if (s.playing) setPlayback({ is_playing: true })
      else advance('played')
      return { success: true }
    }],
    ['POST', '/api/admin/queue/seek', ({ body }) => {
      const ms = parseInt(body.position_ms, 10)
      if (!Number.isFinite(ms) || ms < 0) fail(400, 'position_ms must be a non-negative number')
      requireSpotify()
      if (s.playing) {
        if (ms > trackById(s.playing.track_id).duration_ms) fail(400, 'position_ms exceeds track duration')
        setPlayback({ progress_ms: ms })
      }
      return { success: true }
    }],
    ['POST', '/api/admin/queue/clear-spotify', () => {
      requireSpotify()
      if (!s.playing) fail(400, 'Nothing is playing on Spotify right now.')
      s.spotifyTail = []
      return { success: true, message: 'Spotify queue cleared. Current song kept playing.' }
    }],

    ['GET', '/api/admin/songs', ({ query }) => {
      const list = query.list === 'deny' ? 'deny' : 'allow'
      return { list, ...listEntries(list, query, 200) }
    }],
    ['GET', '/api/admin/songs/check', ({ query }) => {
      const id = normalizeTrackId(query.track_id || query.url || query.id) || fail(400, 'Track ID or URL required')
      return { track_id: id, ...status(id) }
    }],
    ['POST', '/api/admin/songs/search', ({ body }) => ({ tracks: search(body.query, 15).map((t) => ({ ...t, ...status(t.id) })) })],
    ['POST', '/api/admin/songs', ({ body }) => {
      const list = body.list === 'deny' ? 'deny' : 'allow'
      const id = normalizeTrackId(body.track_id || body.track_url) || fail(400, 'Track ID or URL required')
      if (!s.spotifyConnected || !trackById(id)) fail(400, 'Could not find that song on Spotify.')
      const added = addEntry(list, id)
      return { success: added, message: added ? 'Song added.' : 'Song was already on that list.' }
    }],
    ['GET', '/api/admin/songs/whitelist/enabled', () => ({ enabled: on('song_whitelist_enabled') })],
    ['GET', '/api/admin/songs/playlists', ({ query }) => {
      const list = query.list === 'deny' ? 'deny' : 'allow'
      return {
        list,
        playlists: s.playlists.filter((p) => p.list_type === list).sort((a, b) => b.created_at - a.created_at)
          .map((p) => ({ ...playlistRow(p), song_count: s.songs.filter((e) => e.playlist_id === p.id).length }))
      }
    }],
    ['POST', '/api/admin/songs/playlists', ({ body }) => {
      const list = body.list_type === 'deny' ? 'deny' : 'allow'
      const raw = str(body.playlist_id || body.playlist_url).trim() || fail(400, 'Playlist or album ID or URL required')
      requireSpotify()
      const hit = raw.match(/(playlist|album)[:/]([a-zA-Z0-9]+)/)
      const kind = hit?.[1] || 'playlist'
      const spotifyId = hit?.[2] || raw.split('?')[0]
      let p = s.playlists.find((x) => x.list_type === list && x.playlist_id === spotifyId)
      if (!p) {
        const start = [...spotifyId].reduce((n, ch) => n + ch.charCodeAt(0), 0) % DEMO_TRACKS.length
        p = {
          id: uuid(), list_type: list, playlist_id: spotifyId,
          playlist_name: kind === 'album' ? DEMO_TRACKS[start].album : `Demo playlist ${s.playlists.length + 1}`,
          source_type: kind, created_at: nowSec(),
          tracks: (kind === 'album' ? [0] : [0, 3, 6]).map((o) => DEMO_TRACKS[(start + o) % DEMO_TRACKS.length].id)
        }
        s.playlists.push(p)
      }
      p.auto_push = body.auto_push === true
      const count = syncPlaylist(p)
      return { success: true, playlist: playlistRow(p), track_count: count, message: `Imported ${count} songs.` }
    }],
    ['PATCH', '/api/admin/songs/playlists/:id', ({ params, body }) => {
      const p = playlist(params.id)
      p.auto_push = body.auto_push === true
      return { success: true, auto_push: p.auto_push }
    }],
    ['POST', '/api/admin/songs/playlists/:id/sync', ({ params }) => {
      const p = playlist(params.id)
      requireSpotify()
      const count = syncPlaylist(p)
      return { success: true, track_count: count, message: `Synced ${count} songs.` }
    }],
    ['DELETE', '/api/admin/songs/playlists/:id', ({ params }) => {
      const p = playlist(params.id)
      s.playlists = s.playlists.filter((x) => x !== p)
      s.songs = s.songs.filter((e) => e.playlist_id !== p.id)
      return { success: true, message: 'Playlist removed' }
    }],
    ['GET', '/api/admin/songs/playlists/:id/songs', ({ params, query }) => {
      const p = playlist(params.id)
      const rows = s.songs.filter((e) => e.playlist_id === p.id).map((e) => ({ ...song(e.track_id), created_at: e.created_at }))
      return { playlist: playlistRow(p), ...paginate(rows, query, 200) }
    }],
    ['DELETE', '/api/admin/songs/playlists/:id/songs/:track', ({ params }) => {
      const p = playlist(params.id)
      s.songs = s.songs.filter((e) => !(e.playlist_id === p.id && e.track_id === params.track))
      return { success: true, message: 'Song removed from this playlist.' }
    }],
    ['GET', '/api/admin/songs/requests', ({ query }) => {
      const st = ['pending', 'approved', 'denied'].includes(query.status) ? query.status : 'pending'
      return { requests: s.songRequests.filter((r) => r.status === st).sort((a, b) => b.created_at - a.created_at).map((r) => ({ ...r, ...song(r.track_id) })) }
    }],
    ['POST', '/api/admin/songs/requests/:id/approve', ({ params }) => {
      const r = songRequest(params.id)
      addEntry('allow', r.track_id, 'request')
      s.songs = s.songs.filter((e) => !(e.list === 'deny' && e.track_id === r.track_id))
      Object.assign(r, { status: 'approved', resolved_at: nowSec() })
      return { success: true, message: 'Request approved and song added to the allowlist.' }
    }],
    ['POST', '/api/admin/songs/requests/:id/deny', ({ params }) => {
      Object.assign(songRequest(params.id), { status: 'denied', resolved_at: nowSec() })
      return { success: true, message: 'Request denied.' }
    }],
    ['DELETE', '/api/admin/songs/:list/:track', ({ params }) => {
      if (!['allow', 'deny'].includes(params.list)) fail(404, 'Not found')
      const id = normalizeTrackId(params.track)
      s.songs = s.songs.filter((e) => !(e.list === params.list && e.track_id === id))
      return { success: true, message: 'Track removed from list' }
    }],

    ['GET', '/api/admin/devices', ({ query }) => {
      const columns = ['id', 'last_queue_attempt', 'first_seen', 'cooldown_expires', 'created_at', 'username', 'status']
      const col = columns.includes(query.sort) ? query.sort : 'last_queue_attempt'
      const dir = query.order === 'asc' ? 1 : -1
      const now = nowSec()
      const devices = Object.values(s.devices).filter((d) => !query.status || d.status === query.status).sort((a, b) => {
        const x = a[col]
        const y = b[col]
        if (x == null || y == null) return x == null && y == null ? 0 : x == null ? -dir : dir
        return (x < y ? -1 : x > y ? 1 : 0) * dir
      }).slice(0, 100).map((d) => {
        const cooling = d.cooldown_expires && d.cooldown_expires > now
        return { ...d, is_cooling_down: cooling, cooldown_remaining: cooling ? d.cooldown_expires - now : 0, display_id: displayId(d.id) }
      })
      return { devices }
    }],
    ['POST', '/api/admin/devices/reset-all-cooldowns', () => {
      for (const d of Object.values(s.devices)) d.cooldown_expires = null
      return { success: true, message: 'All cooldowns reset' }
    }],
    ['GET', '/api/admin/devices/:id', ({ params, query }) => {
      const d = device(params.id)
      const rows = s.attempts.filter((a) => a.fingerprint_id === d.id).sort((a, b) => b.timestamp - a.timestamp)
      return { device: d, attempts: rows.slice(0, clamp(int(query.limit, 100) || 100, 1, 200)), total_attempts: rows.length }
    }],
    ['POST', '/api/admin/devices/:id/reset-cooldown', ({ params }) => {
      const d = device(params.id)
      d.cooldown_expires = null
      const start = nowSec() - cooldownDuration()
      for (const a of s.attempts) if (a.fingerprint_id === d.id && a.status === 'success' && a.timestamp > start) a.timestamp = start - 1
      return { success: true, message: 'Cooldown reset' }
    }],
    ['POST', '/api/admin/devices/:id/block', ({ params }) => blockDevice(device(params.id).id)],
    ['POST', '/api/admin/devices/:id/unblock', ({ params }) => {
      device(params.id).status = 'active'
      return { success: true, message: 'Device unblocked' }
    }],
    ['POST', '/api/admin/devices/:id/allowlist', ({ params }) => {
      if (!addAllow(device(params.id).id)) fail(409, 'Device is already on the allowlist.')
      return { success: true, message: 'Device added to allowlist', entries: allowEntries() }
    }],
    ['DELETE', '/api/admin/devices/:id/allowlist', ({ params }) => {
      const before = s.allowlist.length
      s.allowlist = s.allowlist.filter((e) => e.fingerprint_id !== params.id)
      if (s.allowlist.length === before) fail(404, 'Device is not on the allowlist.')
      return { success: true, message: 'Device removed from allowlist', entries: allowEntries() }
    }],

    ['GET', '/api/admin/guest-whitelist', () => ({ enabled: on('guest_whitelist_enabled'), oauth_required: oauthRequired(), entries: allowEntries() })],
    ['POST', '/api/admin/guest-whitelist', ({ body }) => {
      const id = str(body.fingerprint_id, 128).trim() || null
      const email = str(body.email).trim().toLowerCase() || null
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.')
      if (email && !oauthRequired()) fail(400, 'Email allowlist entries require guest sign-in (Google, GitHub, or Discord) to be enabled.')
      if (id) device(id)
      if (!id && !email) fail(400, 'fingerprint_id, guest_identity_id, or email is required')
      if (!addAllow(id, email, str(body.note).trim().slice(0, 200) || null)) fail(409, 'Guest is already on the allowlist.')
      return { success: true, message: 'Guest added to allowlist', entries: allowEntries() }
    }],
    ['GET', '/api/admin/guest-whitelist/requests', ({ query }) => ({
      requests: accessRequests(['pending', 'approved', 'denied'].includes(query.status) ? query.status : 'pending')
    })],
    ['POST', '/api/admin/guest-whitelist/requests/:id/approve', ({ params }) => {
      const r = resolveAccess(params.id, 'approved')
      if (!s.devices[r.fingerprint_id]) fail(404, 'Device not found.')
      addAllow(r.fingerprint_id)
      return { success: true, entries: allowEntries(), requests: accessRequests() }
    }],
    ['POST', '/api/admin/guest-whitelist/requests/:id/deny', ({ params }) => {
      resolveAccess(params.id, 'denied')
      return { success: true, requests: accessRequests() }
    }],
    ['DELETE', '/api/admin/guest-whitelist/:id', ({ params }) => {
      const before = s.allowlist.length
      s.allowlist = s.allowlist.filter((e) => e.id !== params.id)
      if (s.allowlist.length === before) fail(404, 'Allowlist entry not found')
      return { success: true, message: 'Guest removed from allowlist', entries: allowEntries() }
    }],

    ['POST', '/api/admin/reset-settings', ({ body }) => {
      confirmSlug(body)
      s.config = createDefaultConfig()
      return { success: true, message: 'Settings restored to defaults.' }
    }],
    ['POST', '/api/admin/reset-all-data', ({ body }) => {
      confirmSlug(body)
      Object.assign(s, { attempts: [], votes: [], queue: [], history: [], prequeue: [], devices: {}, accessRequests: [] })
      s.allowlist = s.allowlist.filter((e) => !e.fingerprint_id)
      s.songs = s.songs.filter((e) => e.list !== 'deny')
      if (s.playing?.queue_item_id) Object.assign(s.playing, { queue_item_id: null, fingerprint_id: null })
      return { success: true, message: 'Guest data has been cleared.' }
    }],
    ['PATCH', '/api/platform/instances/:slug', ({ body }) => {
      const raw = body.displayName ?? body.display_name
      if (raw === undefined && body.slug === undefined) fail(400, 'Display name is required')
      let name = s.displayName
      let slug = s.slug
      if (raw !== undefined) {
        if (typeof raw !== 'string') fail(400, 'Display name is required')
        name = raw.trim().slice(0, 80) || fail(400, 'Display name cannot be empty')
      }
      if (body.slug !== undefined) {
        slug = str(body.slug).trim().toLowerCase()
        if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug) || RESERVED_SLUGS.has(slug)) {
          fail(400, 'Invalid queue URL id. Use 3-32 lowercase letters, numbers, or hyphens.', { code: 'invalid_slug' })
        }
      }
      Object.assign(s, { displayName: name, slug })
      return { success: true, instance: { slug, display_name: name } }
    }]
  ]
  return { routes, tick }
}

function match(pattern, path) {
  const want = pattern.split('/')
  const got = path.split('/')
  if (want.length !== got.length) return null
  const params = {}
  for (let i = 0; i < want.length; i += 1) {
    if (want[i].startsWith(':')) params[want[i].slice(1)] = decodeURIComponent(got[i])
    else if (want[i] !== got[i]) return null
  }
  return params
}

function readBody(data) {
  if (!data) return {}
  if (typeof data === 'string') {
    try { return JSON.parse(data) || {} } catch { return {} }
  }
  return data
}

/** Answer an axios request from the demo state stored in this browser. */
export function handleDemoRequest(config) {
  const method = String(config.method || 'get').toUpperCase()
  const url = new URL(config.url || '/', 'http://demo.local')
  const path = url.pathname.replace(/^\/[^/]+(?=\/api\/)/, '').replace(/\/$/, '')
  const query = { ...Object.fromEntries(url.searchParams), ...(config.params || {}) }
  const body = readBody(config.data)

  if (method === 'DELETE' && path.startsWith('/api/platform/instances/')) {
    resetStore()
    return { status: 200, data: { success: true } }
  }

  const state = loadStore()
  const api = createApi(state)
  api.tick()
  let reply = new Reply(404, { error: 'Not found' })
  for (const [m, pattern, handler] of api.routes) {
    if (m !== method) continue
    const params = match(pattern, path)
    if (!params) continue
    try {
      reply = new Reply(200, handler({ params, query, body }))
    } catch (e) {
      if (!(e instanceof Reply)) throw e
      reply = e
    }
    break
  }
  saveStore(state)
  return { status: reply.status, data: JSON.parse(JSON.stringify(reply.data)) }
}
