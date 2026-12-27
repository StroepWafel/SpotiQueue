-- Guest identity cookie, verified email, Discord sign-in and guest OAuth modes.

ALTER TABLE guest_identities
  ADD COLUMN IF NOT EXISTS cookie_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS verified_email TEXT,
  ADD COLUMN IF NOT EXISTS discord_id TEXT,
  ADD COLUMN IF NOT EXISTS discord_username TEXT,
  ADD COLUMN IF NOT EXISTS discord_avatar TEXT,
  ADD COLUMN IF NOT EXISTS discord_refresh_token_enc TEXT,
  ADD COLUMN IF NOT EXISTS discord_avatar_refreshed_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS guest_identities_cookie_token_hash_uidx
  ON guest_identities (cookie_token_hash)
  WHERE cookie_token_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS guest_identities_discord_id_unique
  ON guest_identities (discord_id)
  WHERE discord_id IS NOT NULL;

ALTER TABLE fingerprints
  ADD COLUMN IF NOT EXISTS discord_id TEXT,
  ADD COLUMN IF NOT EXISTS discord_username TEXT,
  ADD COLUMN IF NOT EXISTS discord_avatar TEXT;

ALTER TABLE oauth_states DROP CONSTRAINT IF EXISTS oauth_states_provider_check;
ALTER TABLE oauth_states
  ADD CONSTRAINT oauth_states_provider_check
  CHECK (provider IN ('google', 'github', 'discord'));

UPDATE instance_config SET value = 'required'
WHERE key IN ('require_google_auth', 'require_github_auth', 'require_discord_auth') AND value = 'true';
UPDATE instance_config SET value = 'off'
WHERE key IN ('require_google_auth', 'require_github_auth', 'require_discord_auth') AND value = 'false';
