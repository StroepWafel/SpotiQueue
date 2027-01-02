/** Shared Spotify search form: Search vs Clear results button state. */

export function normalizeSpotifySearchQuery(raw) {
  return String(raw ?? '').trim()
}

/** True when results should be dismissible (matched query or field cleared after search). */
export function showClearSpotifySearchResults(query, lastSearchedQuery, resultCount) {
  if (resultCount <= 0) return false
  const q = normalizeSpotifySearchQuery(query)
  const last = normalizeSpotifySearchQuery(lastSearchedQuery)
  if (last === '') return false
  if (q === '') return true
  return q === last
}

/** Enter/submit should not re-search or clear when results already shown for this query. */
export function shouldSkipDuplicateSpotifySearch(query, lastSearchedQuery, resultCount, isSearching) {
  if (isSearching) return true
  return showClearSpotifySearchResults(query, lastSearchedQuery, resultCount)
}
