-- One whitelist and one blacklist with membership rows, playlist sources and guest song requests.

ALTER TABLE song_playlists RENAME TO legacy_song_playlists;
ALTER INDEX song_playlists_pkey RENAME TO legacy_song_playlists_pkey;
ALTER INDEX song_playlists_instance_idx RENAME TO legacy_song_playlists_instance_idx;

CREATE TABLE song_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  list_type TEXT NOT NULL CHECK (list_type IN ('allow', 'deny')),
  playlist_id TEXT NOT NULL,
  playlist_name TEXT NOT NULL,
  auto_push BOOLEAN NOT NULL DEFAULT false,
  last_synced_at BIGINT,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT,
  source_type TEXT NOT NULL DEFAULT 'playlist',
  UNIQUE (instance_id, list_type, playlist_id)
);

CREATE TABLE IF NOT EXISTS whitelisted_tracks (
  id SERIAL PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  track_name TEXT,
  artist_name TEXT,
  album_art TEXT,
  source TEXT NOT NULL CHECK (source IN ('manual', 'playlist', 'request')),
  playlist_id UUID REFERENCES song_playlists(id) ON DELETE CASCADE,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT
);
CREATE INDEX IF NOT EXISTS whitelisted_tracks_instance_idx ON whitelisted_tracks (instance_id);
CREATE INDEX IF NOT EXISTS whitelisted_tracks_instance_track ON whitelisted_tracks (instance_id, track_id);

CREATE TABLE IF NOT EXISTS guest_song_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  track_name TEXT,
  artist_name TEXT,
  album_art TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  fingerprint_id TEXT,
  requested_by TEXT,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT,
  resolved_at BIGINT
);
CREATE INDEX IF NOT EXISTS guest_song_requests_instance_idx ON guest_song_requests (instance_id, status);

ALTER TABLE banned_tracks DROP CONSTRAINT IF EXISTS banned_tracks_instance_id_track_id_key;
ALTER TABLE banned_tracks
  ADD COLUMN IF NOT EXISTS track_name TEXT,
  ADD COLUMN IF NOT EXISTS artist_name TEXT,
  ADD COLUMN IF NOT EXISTS album_art TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS playlist_id UUID REFERENCES song_playlists(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS banned_tracks_instance_track_idx ON banned_tracks (instance_id, track_id);

-- Earlier bans were always enforced, so keep the merged blacklist on for those queues.
UPDATE instance_config c SET value = 'true'
WHERE c.key = 'song_blacklist_enabled' AND c.value = 'false'
  AND EXISTS (SELECT 1 FROM banned_tracks b WHERE b.instance_id = c.instance_id);

-- Keep tracks from the old named lists as manual entries.
INSERT INTO whitelisted_tracks (instance_id, track_id, track_name, artist_name, album_art, source, created_at)
SELECT DISTINCT ON (p.instance_id, t.track_id)
  p.instance_id, t.track_id, t.track_name, t.artist_name, t.album_art, 'manual', EXTRACT(EPOCH FROM t.added_at)::BIGINT
FROM song_playlist_tracks t JOIN legacy_song_playlists p ON p.id = t.playlist_id
WHERE p.list_type = 'whitelist'
ORDER BY p.instance_id, t.track_id, t.added_at DESC;

INSERT INTO banned_tracks (instance_id, track_id, track_name, artist_name, album_art, source, created_at)
SELECT DISTINCT ON (p.instance_id, t.track_id)
  p.instance_id, t.track_id, t.track_name, t.artist_name, t.album_art, 'manual', EXTRACT(EPOCH FROM t.added_at)::BIGINT
FROM song_playlist_tracks t JOIN legacy_song_playlists p ON p.id = t.playlist_id
WHERE p.list_type = 'blacklist'
  AND NOT EXISTS (SELECT 1 FROM banned_tracks b WHERE b.instance_id = p.instance_id AND b.track_id = t.track_id)
ORDER BY p.instance_id, t.track_id, t.added_at DESC;

INSERT INTO guest_song_requests (id, instance_id, track_id, track_name, artist_name, album_art, status, fingerprint_id, requested_by, created_at)
SELECT r.id, r.instance_id, r.track_id, r.track_name, r.artist_name, r.album_art,
  CASE WHEN r.status = 'declined' THEN 'denied' ELSE r.status END,
  r.fingerprint_id, f.username, EXTRACT(EPOCH FROM r.created_at)::BIGINT
FROM song_list_requests r
LEFT JOIN fingerprints f ON f.instance_id = r.instance_id AND f.id = r.fingerprint_id;

DROP TABLE song_playlist_tracks;
DROP TABLE legacy_song_playlists;
DROP TABLE song_list_requests;

-- The old visibility switch wrote only song_lists_visible.
UPDATE instance_config c SET value = 'true'
FROM instance_config l
WHERE l.instance_id = c.instance_id AND l.key = 'song_lists_visible' AND l.value = 'true'
  AND c.key IN ('song_whitelist_visible', 'song_blacklist_visible');
