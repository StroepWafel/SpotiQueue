-- Remove the local guest username and password feature.

DELETE FROM instance_config WHERE key = 'guest_local_auth_enabled';

-- Keep access for guests who were allowlisted by their local username.
INSERT INTO guest_allowlist (instance_id, kind, value, note, created_at)
SELECT a.instance_id, 'fingerprint', f.id, a.note, a.created_at
FROM guest_allowlist a
JOIN fingerprints f ON f.instance_id = a.instance_id AND f.guest_local_username = a.value
WHERE a.kind = 'guest_username'
ON CONFLICT (instance_id, kind, value) DO NOTHING;

DELETE FROM guest_allowlist WHERE kind = 'guest_username';
ALTER TABLE guest_allowlist DROP CONSTRAINT IF EXISTS guest_allowlist_kind_check;
ALTER TABLE guest_allowlist ADD CONSTRAINT guest_allowlist_kind_check
  CHECK (kind IN ('fingerprint', 'email', 'github_id', 'google_id'));

DROP INDEX IF EXISTS fingerprints_instance_guest_local_username_idx;
ALTER TABLE fingerprints DROP COLUMN IF EXISTS guest_local_username;
ALTER TABLE fingerprints DROP COLUMN IF EXISTS password_hash;
