export const DEMO_TRACKS = [
  {
    id: "0VjIjW4GlUZAMYd2vXMi3b",
    name: "Blinding Lights",
    artists: "The Weeknd",
    album: "After Hours",
    duration_ms: 200040,
    album_art: "https://i.scdn.co/image/ab67616d0000b2738863bc11d2aa12b54f5aeb36",
    uri: "spotify:track:0VjIjW4GlUZAMYd2vXMi3b",
    explicit: false
  },
  {
    id: "7hQJA50XrCWABAu5v6QZ4i",
    name: "Don't Stop Me Now",
    artists: "Queen",
    album: "Jazz",
    duration_ms: 209413,
    album_art: "https://i.scdn.co/image/ab67616d0000b273008b06ec71019afd70153889",
    uri: "spotify:track:7hQJA50XrCWABAu5v6QZ4i",
    explicit: false
  },
  {
    id: "32OlwWuMpZ6b0aN2RZOeMS",
    name: "Uptown Funk",
    artists: "Mark Ronson, Bruno Mars",
    album: "Uptown Special",
    duration_ms: 269626,
    album_art: "https://i.scdn.co/image/ab67616d0000b2739860171ddfee17f77a570cf6",
    uri: "spotify:track:32OlwWuMpZ6b0aN2RZOeMS",
    explicit: false
  },
  {
    id: "4u7EnebtmKWzUH433cf5Qv",
    name: "Bohemian Rhapsody",
    artists: "Queen",
    album: "A Night At The Opera",
    duration_ms: 354320,
    album_art: "https://i.scdn.co/image/ab67616d0000b273e319baafd16e84f0408af2a0",
    uri: "spotify:track:4u7EnebtmKWzUH433cf5Qv",
    explicit: false
  },
  {
    id: "0ofHAoxe9vBkTCp2UQIavz",
    name: "Dreams",
    artists: "Fleetwood Mac",
    album: "Rumours",
    duration_ms: 257800,
    album_art: "https://i.scdn.co/image/ab67616d0000b273e52a59a28efa4773dd2bfe1b",
    uri: "spotify:track:0ofHAoxe9vBkTCp2UQIavz",
    explicit: false
  },
  {
    id: "2grjqo0Frpf2okIBiifQKs",
    name: "September",
    artists: "Earth, Wind & Fire",
    album: "The Best of Earth, Wind & Fire Vol. 1",
    duration_ms: 215093,
    album_art: "https://i.scdn.co/image/ab67616d0000b2732e7558daae7a80e1f5819aa1",
    uri: "spotify:track:2grjqo0Frpf2okIBiifQKs",
    explicit: false
  },
  {
    id: "0GjEhVFGZW8afUYGChu3Rr",
    name: "Dancing Queen",
    artists: "ABBA",
    album: "Arrival",
    duration_ms: 230400,
    album_art: "https://i.scdn.co/image/ab67616d0000b27370f7a1b35d5165c85b95a0e0",
    uri: "spotify:track:0GjEhVFGZW8afUYGChu3Rr",
    explicit: false
  },
  {
    id: "4uLU6hMCjMI75M1A2tKUQC",
    name: "Never Gonna Give You Up",
    artists: "Rick Astley",
    album: "Whenever You Need Somebody",
    duration_ms: 213573,
    album_art: "https://i.scdn.co/image/ab67616d0000b273255e131abc1410833be95673",
    uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
    explicit: false
  },
  {
    id: "3n3Ppam7vgaVa1iaRUc9Lp",
    name: "Mr. Brightside",
    artists: "The Killers",
    album: "Hot Fuss",
    duration_ms: 222973,
    album_art: "https://i.scdn.co/image/ab67616d0000b2739c284a6855f4945dc5a3cd73",
    uri: "spotify:track:3n3Ppam7vgaVa1iaRUc9Lp",
    explicit: false
  },
  {
    id: "7qiZfU4dY1lWllzX7mPBI3",
    name: "Shape of You",
    artists: "Ed Sheeran",
    album: "Divide",
    duration_ms: 233712,
    album_art: "https://i.scdn.co/image/ab67616d0000b273ba5db46f4b838ef6027e6f96",
    uri: "spotify:track:7qiZfU4dY1lWllzX7mPBI3",
    explicit: false
  }
]

const LYRIC_LINES = [
  'Lights low in the hallway',
  'Bass hums like a heartbeat',
  'Pass the phone and pick a song',
  'This is only a demo queue',
  'No Spotify account needed',
  'Search, add and vote',
  'Open the admin panel to moderate',
  'Welcome to SpotiQueue'
]

/** Simulated lyrics that repeat across the whole track. */
export function demoLyrics(durationMs) {
  const lines = []
  for (let i = 0, ms = 2000; ms < durationMs; i += 1, ms += 6000) {
    const s = Math.floor(ms / 1000)
    const timeTag = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.00`
    lines.push({ timeTag, words: LYRIC_LINES[i % LYRIC_LINES.length], startTimeMs: ms })
  }
  return { syncType: 'LINE_SYNCED', lines }
}

export function createDefaultConfig() {
  return {
    cooldown_duration: '300',
    songs_before_cooldown: '5',
    fingerprinting_enabled: 'true',
    url_input_enabled: 'true',
    search_ui_enabled: 'true',
    queueing_enabled: 'true',
    rate_limit_redirect_to_admin: 'false',
    rate_limit_custom_message_enabled: 'false',
    rate_limit_custom_message: '',
    require_username: 'false',
    voting_enabled: 'true',
    voting_downvote_enabled: 'true',
    require_google_auth: 'off',
    require_github_auth: 'off',
    require_discord_auth: 'off',
    guest_whitelist_enabled: 'false',
    prequeue_enabled: 'false',
    aura_enabled: 'false',
    lyrics_delay_seconds: '0',
    max_song_duration: '0',
    queue_url: '',
    queue_undo_enabled: 'true',
    queue_undo_max_songs: '1',
    vote_bump_enabled: 'true',
    vote_bump_first_threshold: '3',
    vote_bump_growth: '3.3',
    vote_bump_max_steps: '3',
    ban_explicit: 'false',
    song_whitelist_enabled: 'false',
    song_blacklist_enabled: 'true',
    song_lists_visible: 'false',
    song_whitelist_visible: 'true',
    song_blacklist_visible: 'true',
    song_requests_enabled: 'true',
    guest_show_queue_length_estimate: 'true',
    guest_show_song_time_until: 'true',
    bigscreen_show_queue_length_estimate: 'true',
    bigscreen_show_song_time_until: 'true',
    theme_enabled: 'false',
    active_theme: 'spotiqueue',
    custom_themes: '[]'
  }
}

export function trackById(id) {
  return DEMO_TRACKS.find((t) => t.id === id) || null
}

export function parseSpotifyUrl(url) {
  if (typeof url !== 'string') return null
  const match = url.trim().match(/(?:spotify:track:|open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([a-zA-Z0-9]+)/)
  return match ? match[1] : null
}

export function normalizeTrackId(input) {
  if (typeof input !== 'string' || !input.trim()) return ''
  return parseSpotifyUrl(input) || input.trim().split('?')[0]
}

export const DEMO_GUEST_ID = 'd3m0c0ffee0000000000000000000001'
const SAMPLE_GUESTS = [
  ['a1b2c3d4e5f60718293a4b5c6d7e8f90', 'Maya'],
  ['b2c3d4e5f60718293a4b5c6d7e8f90a1', 'Jordan'],
  ['c3d4e5f60718293a4b5c6d7e8f90a1b2', 'Priya'],
  ['d4e5f60718293a4b5c6d7e8f90a1b2c3', 'Leo']
]

export function newDevice(id, username = null, seen = Math.floor(Date.now() / 1000)) {
  return {
    id,
    guest_identity_id: null,
    first_seen: seen,
    last_queue_attempt: null,
    cooldown_expires: null,
    status: 'active',
    username,
    google_id: null, google_username: null, google_avatar: null,
    github_id: null, github_username: null, github_avatar: null,
    discord_id: null, discord_username: null, discord_avatar: null,
    created_at: seen
  }
}

export function createInitialState() {
  const nowMs = Date.now()
  const now = Math.floor(nowMs / 1000)
  let seq = 0
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
  const guests = SAMPLE_GUESTS.map(([gid]) => gid)
  const devices = Object.fromEntries(SAMPLE_GUESTS.map(([gid, name], i) => [gid, newDevice(gid, name, now - (i + 2) * 86400)]))
  devices[DEMO_GUEST_ID] = newDevice(DEMO_GUEST_ID, null, now)

  const queue = [1, 2, 3, 4].map((t, i) => ({
    id: id(), track_id: DEMO_TRACKS[t].id, fingerprint_id: guests[i], home_position: i + 1, created_at: nowMs - (10 - i) * 60000
  }))
  const votes = [
    { queue_item_id: queue[0].id, track_id: queue[0].track_id, fingerprint_id: guests[1], direction: 1, at: now - 300 },
    { queue_item_id: queue[0].id, track_id: queue[0].track_id, fingerprint_id: guests[2], direction: 1, at: now - 280 },
    { queue_item_id: queue[1].id, track_id: queue[1].track_id, fingerprint_id: guests[0], direction: 1, at: now - 200 },
    { queue_item_id: queue[2].id, track_id: queue[2].track_id, fingerprint_id: guests[3], direction: -1, at: now - 100 }
  ]

  const attempts = []
  const history = []
  for (let i = 0; i < 90; i += 1) {
    const t = DEMO_TRACKS[(i * i + i) % 9]
    const gid = guests[(i * 3 + (i >> 2)) % guests.length]
    const day = i < 20 ? 0 : 1 + (i % 28)
    const at = now - 900 - day * 86400 - ((i * 1777) % (day ? 4 * 3600 : 20 * 3600))
    const failed = i % 11 === 5
    attempts.push({
      id: i + 1, fingerprint_id: gid, track_id: t.id, track_name: t.name, artist_name: t.artists,
      status: failed ? 'failed' : 'success', error_message: failed ? 'This song is already in the queue.' : null,
      timestamp: at, queue_item_id: null
    })
    if (!failed) history.push({ status: i % 13 === 0 ? 'skipped' : i % 17 === 0 ? 'removed' : 'played', at })
    devices[gid].last_queue_attempt = Math.max(devices[gid].last_queue_attempt || 0, at)
  }
  for (const item of queue) {
    const t = trackById(item.track_id)
    attempts.push({
      id: attempts.length + 1, fingerprint_id: item.fingerprint_id, track_id: t.id, track_name: t.name, artist_name: t.artists,
      status: 'success', error_message: null, timestamp: Math.floor(item.created_at / 1000), queue_item_id: item.id
    })
    devices[item.fingerprint_id].last_queue_attempt = Math.floor(item.created_at / 1000)
  }

  const playlistId = id()
  const entry = (list, t, source = 'manual', playlist_id = null) => ({ list, track_id: DEMO_TRACKS[t].id, source, playlist_id, created_at: now - 3600 })

  return {
    slug: 'demo',
    displayName: 'Demo Queue',
    config: createDefaultConfig(),
    spotifyConnected: true,
    devices,
    queue,
    spotifyTail: [DEMO_TRACKS[8].id],
    playing: { track_id: DEMO_TRACKS[0].id, queue_item_id: null, fingerprint_id: null, progress_ms: 42000, at: nowMs, is_playing: true },
    votes,
    attempts,
    history,
    prequeue: [{ id: id(), fingerprint_id: guests[1], track_id: DEMO_TRACKS[6].id, status: 'pending', created_at: now - 240 }],
    songs: [entry('allow', 0), entry('allow', 1), entry('allow', 4, 'playlist', playlistId), entry('allow', 5, 'playlist', playlistId), entry('deny', 9)],
    playlists: [{ id: playlistId, list_type: 'allow', playlist_id: 'demoplaylist', playlist_name: 'Friday warm-up', source_type: 'playlist', auto_push: false, last_synced_at: now - 3600, created_at: now - 3600, tracks: [DEMO_TRACKS[4].id, DEMO_TRACKS[5].id] }],
    songRequests: [{ id: id(), track_id: DEMO_TRACKS[7].id, status: 'pending', fingerprint_id: guests[2], requested_by: 'Priya', created_at: now - 600, resolved_at: null }],
    allowlist: [{ id: id(), fingerprint_id: guests[0], allowed_email: null, created_at: new Date(nowMs - 86400000).toISOString() }],
    accessRequests: [{ id: id(), fingerprint_id: guests[3], message: 'Table 4', status: 'pending', created_at: new Date(nowMs - 120000).toISOString(), resolved_at: null }]
  }
}
