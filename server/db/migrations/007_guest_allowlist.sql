-- Guest allowlist entries with every known identifier, and guest access requests.

CREATE TABLE IF NOT EXISTS guest_whitelist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT,
  guest_identity_id UUID REFERENCES guest_identities(id) ON DELETE CASCADE,
  allowed_email TEXT,
  allowed_google_id TEXT,
  allowed_github_id TEXT,
  allowed_discord_id TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT guest_whitelist_check CHECK (
    fingerprint_id IS NOT NULL
    OR guest_identity_id IS NOT NULL
    OR allowed_email IS NOT NULL
    OR allowed_google_id IS NOT NULL
    OR allowed_github_id IS NOT NULL
    OR allowed_discord_id IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_fingerprint_idx
  ON guest_whitelist (instance_id, fingerprint_id) WHERE fingerprint_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_identity_idx
  ON guest_whitelist (instance_id, guest_identity_id) WHERE guest_identity_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_email_idx
  ON guest_whitelist (instance_id, lower(allowed_email)) WHERE allowed_email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_google_id_idx
  ON guest_whitelist (instance_id, allowed_google_id) WHERE allowed_google_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_github_id_idx
  ON guest_whitelist (instance_id, allowed_github_id) WHERE allowed_github_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_instance_discord_id_idx
  ON guest_whitelist (instance_id, allowed_discord_id) WHERE allowed_discord_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS guest_whitelist_instance_idx ON guest_whitelist (instance_id);
CREATE INDEX IF NOT EXISTS guest_identities_verified_email_lower_idx
  ON guest_identities (lower(verified_email)) WHERE verified_email IS NOT NULL;

INSERT INTO guest_whitelist (id, instance_id, fingerprint_id, allowed_email, allowed_google_id, allowed_github_id, note, created_at)
SELECT id, instance_id,
  CASE WHEN kind = 'fingerprint' THEN value END,
  CASE WHEN kind = 'email' THEN lower(trim(value)) END,
  CASE WHEN kind = 'google_id' THEN value END,
  CASE WHEN kind = 'github_id' THEN value END,
  note, created_at
FROM guest_allowlist
WHERE kind IN ('fingerprint', 'email', 'google_id', 'github_id')
ON CONFLICT DO NOTHING;

DROP TABLE guest_allowlist;

CREATE TABLE IF NOT EXISTS guest_whitelist_requests (
  id TEXT PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  fingerprint_id TEXT NOT NULL,
  guest_identity_id UUID REFERENCES guest_identities(id) ON DELETE SET NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS guest_whitelist_requests_pending_device_idx
  ON guest_whitelist_requests (instance_id, fingerprint_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS guest_whitelist_requests_instance_status_idx
  ON guest_whitelist_requests (instance_id, status);

DELETE FROM instance_config WHERE key = 'guest_whitelist_require_platform_account';
