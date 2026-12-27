-- Account linking for admin Google and GitHub sign-in.
ALTER TABLE oauth_states DROP CONSTRAINT IF EXISTS oauth_states_flow_check;
ALTER TABLE oauth_states
  ADD CONSTRAINT oauth_states_flow_check CHECK (flow IN ('guest', 'account', 'link'));
ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE oauth_states
  ADD CONSTRAINT oauth_states_link_user_check CHECK ((flow = 'link') = (user_id IS NOT NULL));

-- Wrong guesses against a logged reset code.
ALTER TABLE password_reset_log_codes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

-- Track outbound transactional emails for daily budget (10/recipient and 10/user).
CREATE TABLE IF NOT EXISTS email_sends (
  id BIGSERIAL PRIMARY KEY,
  recipient_email TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  subject TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS email_sends_recipient_created_idx
  ON email_sends (recipient_email, created_at DESC);

CREATE INDEX IF NOT EXISTS email_sends_user_created_idx
  ON email_sends (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- Spotify app credentials live on the admin account only.
UPDATE users SET spotify_client_id = s.id, spotify_client_secret_enc = s.secret
FROM (
  SELECT
    (SELECT value FROM platform_settings WHERE key = 'spotify_client_id') AS id,
    (SELECT value FROM platform_settings WHERE key = 'spotify_client_secret') AS secret
) s
WHERE users.spotify_client_id IS NULL AND COALESCE(s.id, '') <> '' AND COALESCE(s.secret, '') <> ''
  AND users.id = (SELECT id FROM users ORDER BY created_at LIMIT 1);
DELETE FROM platform_settings WHERE key IN ('spotify_require_byo', 'spotify_client_id', 'spotify_client_secret');
DELETE FROM user_settings WHERE key = 'custom_env_json';
