import { trackById } from './fixtures.js'

function countBy(rows, keyOf, limit = 8) {
  const counts = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (key == null) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
}

/** Same payload as the server statistics route, computed from demo state. */
export function buildDemoStats(state, rawRange, displayId) {
  const now = Math.floor(Date.now() / 1000)
  const requested = typeof rawRange === 'string' && rawRange ? rawRange.toLowerCase() : '7d'
  const range = ['24h', '7d', '30d'].includes(requested) ? requested : '24h'
  const rangeSeconds = range === '24h' ? 86400 : range === '7d' ? 7 * 86400 : 30 * 86400
  const bucketSeconds = range === '24h' ? 3600 : 86400
  const since = now - rangeSeconds
  const dayStart = now - (now % 86400)
  const devices = Object.values(state.devices)
  const all = state.attempts
  const ok = (a) => a.status === 'success'
  const inRange = all.filter((a) => a.timestamp >= since)
  const successes = inRange.filter(ok)
  const failures = inRange.filter((a) => !ok(a))
  const today = all.filter((a) => a.timestamp >= dayStart)

  const buckets = []
  const depth = []
  for (let t = Math.floor(since / bucketSeconds) * bucketSeconds; t <= now; t += bucketSeconds) {
    const rows = inRange.filter((a) => a.timestamp >= t && a.timestamp < t + bucketSeconds)
    const success = rows.filter(ok).length
    buckets.push({ t, total: rows.length, success, failed: rows.length - success })
    const current = t + bucketSeconds > now
    depth.push({ t, pending_avg: current ? state.queue.length : Math.min(8, success) })
  }

  const guests = new Set(inRange.map((a) => a.fingerprint_id))
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }))
  for (const a of inRange) hours[new Date(a.timestamp * 1000).getUTCHours()].count += 1
  const peak = hours.reduce((best, row) => (row.count > best.count ? row : best), { hour: 0, count: 0 })
  const pairs = new Set(successes.map((a) => `${a.fingerprint_id}:${a.track_id}`))

  const history = state.history.filter((h) => h.at >= since)
  const prequeue = state.prequeue.filter((p) => p.created_at >= since)
  const votes = state.votes.filter((v) => v.at >= since)
  const tally = (rows) => ({
    up: rows.filter((v) => v.direction === 1).length,
    down: rows.filter((v) => v.direction === -1).length,
    net: rows.reduce((sum, v) => sum + v.direction, 0)
  })
  const statusCount = (rows, status) => rows.filter((r) => r.status === status).length

  return {
    today: { total: today.length, successful: today.filter(ok).length },
    devices: {
      total: devices.length,
      active: statusCount(devices, 'active'),
      blocked: statusCount(devices, 'blocked'),
      cooling_down: devices.filter((d) => d.cooldown_expires > now).length
    },
    queue_attempts: { total: all.length, successful: all.filter(ok).length, failed: all.filter((a) => !ok(a)).length },
    series: { range, mode: 'rate', unit: range === '24h' ? 'hour' : 'day', bucketSeconds, buckets },
    breakdown: {
      by_status: countBy(inRange, (a) => a.status, 50).map(([status, count]) => ({ status, count })),
      top_tracks: countBy(successes, (a) => a.track_id).map(([id, count]) => {
        const t = trackById(id)
        return { track_id: id, track_name: t?.name, artist_name: t?.artists, count }
      }),
      top_artists: countBy(successes.flatMap((a) => String(a.artist_name || '').split(',').map((s) => s.trim()).filter(Boolean)), (s) => s)
        .map(([artist_name, count]) => ({ artist_name, count })),
      top_guests: countBy(successes, (a) => a.fingerprint_id).map(([id, count]) => ({
        fingerprint_id: id, display_id: displayId(id), username: state.devices[id]?.username || null, count
      })),
      top_errors: countBy(failures, (a) => a.error_message || a.status).map(([reason, count]) => ({ reason, count })),
      queue_outcomes: { played: statusCount(history, 'played'), skipped: statusCount(history, 'skipped'), removed: statusCount(history, 'removed') },
      prequeue: { pending: statusCount(prequeue, 'pending'), approved: statusCount(prequeue, 'approved'), declined: statusCount(prequeue, 'declined') },
      votes: {
        ...tally(votes),
        top_tracks: [...new Set(votes.map((v) => v.track_id))].map((id) => {
          const t = trackById(id)
          return { track_id: id, track_name: t?.name, artist_name: t?.artists, ...tally(votes.filter((v) => v.track_id === id)) }
        }).sort((a, b) => b.net - a.net || b.up - a.up).slice(0, 8)
      },
      bans: {
        banned_track_count: state.songs.filter((s) => s.list === 'deny').length,
        blocked_attempts: inRange.filter((a) => a.status === 'blocked' || /not allowed|banned/i.test(a.error_message || '')).length
      },
      queue_depth_live: { pending: state.queue.length, handed_off: 0, playing: state.playing?.queue_item_id ? 1 : 0 },
      queue_depth_series: depth
    },
    insights: {
      unique_guests: guests.size,
      avg_songs_per_guest: guests.size ? Math.round((successes.length / guests.size) * 10) / 10 : 0,
      peak_hour: peak,
      peak_hours: hours,
      repeat_rate_pct: successes.length ? Math.round(((successes.length - pairs.size) / successes.length) * 1000) / 10 : 0,
      devices_new: devices.filter((d) => d.first_seen >= since).length,
      devices_returning: [...guests].filter((id) => state.devices[id]?.first_seen < since).length
    }
  }
}
