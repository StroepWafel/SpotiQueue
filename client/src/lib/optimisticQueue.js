let optimisticIdCounter = 0

export function nextOptimisticClientId() {
  optimisticIdCounter += 1
  return `optimistic-${Date.now()}-${optimisticIdCounter}`
}

export function normalizeArtists(artists) {
  if (typeof artists === 'string') return artists
  if (Array.isArray(artists)) return artists.map((a) => a?.name || a).filter(Boolean).join(', ')
  return ''
}

export function buildOptimisticQueueItem(track, { clientId, queueItemId }) {
  return {
    id: track.id,
    name: track.name || 'Queued song',
    artists: normalizeArtists(track.artists),
    album_art: track.album_art || track.album?.images?.[0]?.url || null,
    duration_ms: track.duration_ms ?? null,
    queue_item_id: queueItemId || clientId,
    is_mine: true,
    status: 'pending',
    source: 'spotiqueue',
    votable: true,
    vote_score: 0,
    starting_soon: false,
    _optimistic: true,
    _clientId: clientId
  }
}

export function parseTrackIdFromUrl(url) {
  if (!url || typeof url !== 'string') return null
  const trimmed = url.trim()
  const uriMatch = trimmed.match(/spotify:track:([a-zA-Z0-9]+)/i)
  if (uriMatch) return uriMatch[1]
  const webMatch = trimmed.match(/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/i)
  if (webMatch) return webMatch[1]
  return null
}

/**
 * Merge server queue rows with optimistic adds/removes.
 * Drops optimistic adds once the server reports the same queue item or track.
 */
export function mergeQueueWithOptimistic(serverTracks, { pendingAdds = [], pendingRemoveIds = new Set() } = {}) {
  const pendingRemoveKeys = new Set([...pendingRemoveIds].map((id) => String(id)))
  const base = (serverTracks || []).filter((t) => {
    if (t?.queue_item_id != null && pendingRemoveKeys.has(String(t.queue_item_id))) return false
    return true
  })

  const serverByItemId = new Map(
    base.filter((t) => t.queue_item_id).map((t) => [t.queue_item_id, t])
  )
  const serverSpotiqueueTrackIds = new Set(
    base.filter((t) => t.source === 'spotiqueue' && t.id).map((t) => t.id)
  )

  const addsToShow = pendingAdds.filter((item) => {
    if (item.queue_item_id && serverByItemId.has(item.queue_item_id)) return false
    if (item.id && serverSpotiqueueTrackIds.has(item.id)) return false
    return true
  })

  const spotiqueue = base.filter((t) => t.source === 'spotiqueue')
  const spotifyTail = base.filter((t) => t.source === 'spotify')
  const merged = [...spotiqueue, ...addsToShow, ...spotifyTail]

  return merged.map((track, index) => ({
    ...track,
    position: index + 1
  }))
}

/** Match server vote toggle behavior for optimistic UI. */
export function computeVoteToggle(userVote, direction, net) {
  const currentNet = Number.isFinite(net) ? net : 0
  if (userVote === direction) {
    return { userVote: null, votes: currentNet - direction }
  }
  if (userVote == null) {
    return { userVote: direction, votes: currentNet + direction }
  }
  return { userVote: direction, votes: currentNet - userVote + direction }
}

export function applyOptimisticVotes(baseVotes, baseUserVotes, optimisticVotes) {
  const votes = { ...baseVotes }
  const userVotes = { ...baseUserVotes }
  for (const [queueItemId, patch] of Object.entries(optimisticVotes || {})) {
    if (patch.votes != null) votes[queueItemId] = patch.votes
    if (patch.userVote === null) delete userVotes[queueItemId]
    else if (patch.userVote != null) userVotes[queueItemId] = patch.userVote
  }
  return { votes, userVotes }
}

export function filterUpNext(queue, nowPlaying) {
  const playingIds = new Set([nowPlaying?.id].filter(Boolean))
  return (queue || []).filter((track) => track?.id && !playingIds.has(track.id))
}
