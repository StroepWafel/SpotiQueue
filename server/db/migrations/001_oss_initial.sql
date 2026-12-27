-- SpotiQueue OSS initial schema (multi-instance, no billing / vanity / public API)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  google_id TEXT UNIQUE,
  google_username TEXT,
  google_avatar TEXT,
  google_linked_at TIMESTAMPTZ,
  github_id TEXT UNIQUE,
  github_username TEXT,
  github_avatar TEXT,
  github_linked_at TIMESTAMPTZ,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'platform_admin')),
  banned_at TIMESTAMPTZ,
  email_verified_at TIMESTAMPTZ,
  totp_secret_enc TEXT,
  totp_enabled_at TIMESTAMPTZ,
  totp_backup_codes_hash TEXT[],
  theme TEXT NOT NULL DEFAULT 'system',
  compact_mode BOOLEAN NOT NULL DEFAULT FALSE,
  spotify_client_id TEXT,
  spotify_client_secret_enc TEXT,
  draft_spotify_refresh_token_enc TEXT,
  draft_spotify_user_id TEXT,
  draft_spotify_display_name TEXT,
  draft_spotify_oauth_state TEXT,
  draft_spotify_oauth_state_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_github_id_unique
  ON users (github_id)
  WHERE github_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_theme_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_theme_check CHECK (theme IN ('light', 'dark', 'system'));
  END IF;
END $$;

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, google_linked_at, github_linked_at, created_at)
WHERE email_verified_at IS NULL;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR NOT NULL PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions (expire);

CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  spotify_client_id TEXT,
  spotify_client_secret_enc TEXT,
  spotify_refresh_token_enc TEXT,
  spotify_user_id TEXT,
  spotify_display_name TEXT,
  spotify_oauth_state TEXT,
  spotify_oauth_state_at TIMESTAMPTZ,
  spotify_oauth_binder_hash TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS instances_owner_idx ON instances (owner_user_id);
CREATE INDEX IF NOT EXISTS instances_slug_idx ON instances (slug);
CREATE INDEX IF NOT EXISTS instances_spotify_oauth_state_idx
  ON instances (spotify_oauth_state)
  WHERE spotify_oauth_state IS NOT NULL;

CREATE TABLE IF NOT EXISTS instance_config (
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (instance_id, key)
);

CREATE TABLE IF NOT EXISTS guest_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_id TEXT UNIQUE,
  google_username TEXT,
  google_avatar TEXT,
  github_id TEXT UNIQUE,
  github_username TEXT,
  github_avatar TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT UNIQUE NOT NULL,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  guest_identity_id UUID REFERENCES guest_identities(id) ON DELETE SET NULL,
  fingerprint_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS guest_sessions_instance_idx ON guest_sessions (instance_id);
CREATE INDEX IF NOT EXISTS guest_sessions_token_idx ON guest_sessions (token_hash);

CREATE TABLE IF NOT EXISTS fingerprints (
  id TEXT NOT NULL,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  guest_identity_id UUID REFERENCES guest_identities(id) ON DELETE SET NULL,
  first_seen BIGINT NOT NULL,
  last_queue_attempt BIGINT,
  cooldown_expires BIGINT,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  username TEXT,
  github_id TEXT,
  github_username TEXT,
  github_avatar TEXT,
  google_id TEXT,
  google_username TEXT,
  google_avatar TEXT,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT,
  PRIMARY KEY (instance_id, id)
);
CREATE INDEX IF NOT EXISTS fingerprints_instance_idx ON fingerprints (instance_id);

CREATE TABLE IF NOT EXISTS queue_attempts (
  id SERIAL PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT NOT NULL,
  track_id TEXT,
  track_name TEXT,
  artist_name TEXT,
  status TEXT NOT NULL,
  error_message TEXT,
  timestamp BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT
);
CREATE INDEX IF NOT EXISTS queue_attempts_instance_idx ON queue_attempts (instance_id, fingerprint_id);

CREATE TABLE IF NOT EXISTS votes (
  id SERIAL PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  fingerprint_id TEXT NOT NULL,
  direction INTEGER NOT NULL DEFAULT 1 CHECK (direction IN (1, -1)),
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT,
  UNIQUE (instance_id, track_id, fingerprint_id)
);

CREATE TABLE IF NOT EXISTS pending_queues (
  id TEXT PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  track_name TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_art TEXT,
  track_uri TEXT NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'failed')),
  execute_at BIGINT NOT NULL,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT
);
CREATE INDEX IF NOT EXISTS pending_queues_instance_idx ON pending_queues (instance_id);

CREATE TABLE IF NOT EXISTS pending_queue_locks (
  pending_id TEXT PRIMARY KEY REFERENCES pending_queues(id) ON DELETE CASCADE,
  locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prequeue (
  id TEXT PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  track_name TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_art TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  approved_by TEXT,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT
);
CREATE INDEX IF NOT EXISTS prequeue_instance_idx ON prequeue (instance_id);

CREATE TABLE IF NOT EXISTS banned_tracks (
  id SERIAL PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  artist_id TEXT,
  reason TEXT,
  created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())::BIGINT,
  UNIQUE (instance_id, track_id)
);

CREATE TABLE IF NOT EXISTS email_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'account_delete', 'password_reset', 'admin_device_verify')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS email_tokens_user_purpose_idx ON email_tokens (user_id, purpose);
CREATE INDEX IF NOT EXISTS email_tokens_expires_idx ON email_tokens (expires_at);

CREATE TABLE IF NOT EXISTS password_reset_log_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_reset_log_codes_user_idx ON password_reset_log_codes (user_id);
CREATE INDEX IF NOT EXISTS password_reset_log_codes_expires_idx ON password_reset_log_codes (expires_at);

CREATE TABLE IF NOT EXISTS admin_trusted_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_trusted_devices_user_idx ON admin_trusted_devices (user_id);
CREATE INDEX IF NOT EXISTS admin_trusted_devices_expires_idx ON admin_trusted_devices (expires_at);

CREATE TABLE IF NOT EXISTS user_webauthn_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL,
  public_key BYTEA NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[],
  name TEXT NOT NULL DEFAULT 'Security key',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  CONSTRAINT user_webauthn_credentials_credential_id_unique UNIQUE (credential_id)
);
CREATE INDEX IF NOT EXISTS user_webauthn_credentials_user_idx
  ON user_webauthn_credentials (user_id);