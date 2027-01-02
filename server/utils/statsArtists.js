function splitArtistNames(artistName) {
  return String(artistName || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function mergeArtistCounts(rows) {
  const counts = new Map();
  for (const row of rows || []) {
    const parts = splitArtistNames(row?.artist_name);
    const value = Number(row?.count) || 0;
    if (!parts.length || value <= 0) continue;
    for (const name of parts) {
      counts.set(name, (counts.get(name) || 0) + value);
    }
  }
  return [...counts.entries()]
    .map(([artist_name, count]) => ({ artist_name, count }))
    .sort((a, b) => b.count - a.count || a.artist_name.localeCompare(b.artist_name));
}

module.exports = {
  splitArtistNames,
  mergeArtistCounts
};
