-- One-time server-side OAuth state for the shared Google and GitHub callbacks.
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  flow TEXT NOT NULL CHECK (flow IN ('guest', 'account')),
  instance_id UUID REFERENCES instances(id) ON DELETE CASCADE,
  return_to TEXT,
  fingerprint_id TEXT,
  remember BOOLEAN NOT NULL DEFAULT FALSE,
  redirect_uri TEXT NOT NULL,
  binder_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((flow = 'guest') = (instance_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS oauth_states_created_at_idx ON oauth_states (created_at);
