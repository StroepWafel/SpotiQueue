-- Phase 2: song lists, guest allowlist, local guest auth columns

CREATE TABLE IF NOT EXISTS song_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  list_type TEXT NOT NULL CHECK (list_type IN ('whitelist', 'blacklist', 'requests')),
  name TEXT NOT NULL,
  spotify_playlist_id TEXT,
  auto_push BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS song_playlists_instance_idx ON song_playlists (instance_id, list_type);

CREATE TABLE IF NOT EXISTS song_playlist_tracks (
  id SERIAL PRIMARY KEY,
  playlist_id UUID NOT NULL REFERENCES song_playlists(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  track_name TEXT,
  artist_name TEXT,
  album_art TEXT,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (playlist_id, track_id)
);
CREATE INDEX IF NOT EXISTS song_playlist_tracks_playlist_idx ON song_playlist_tracks (playlist_id);

CREATE TABLE IF NOT EXISTS song_list_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  track_name TEXT,
  artist_name TEXT,
  album_art TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS song_list_requests_instance_idx ON song_list_requests (instance_id, status);

CREATE TABLE IF NOT EXISTS guest_allowlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('fingerprint', 'email', 'github_id', 'google_id', 'guest_username')),
  value TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (instance_id, kind, value)
);
CREATE INDEX IF NOT EXISTS guest_allowlist_instance_idx ON guest_allowlist (instance_id);

ALTER TABLE fingerprints ADD COLUMN IF NOT EXISTS guest_local_username TEXT;
ALTER TABLE fingerprints ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS fingerprints_instance_guest_local_username_idx
  ON fingerprints (instance_id, guest_local_username)
  WHERE guest_local_username IS NOT NULL;