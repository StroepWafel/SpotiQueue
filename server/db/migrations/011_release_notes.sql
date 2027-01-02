-- Newest GitHub release the admin has seen.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_release_notes_version TEXT;
UPDATE users SET last_seen_release_notes_version = s.value
FROM user_settings s
WHERE s.user_id = users.id AND s.key = 'acknowledged_release_tag' AND s.value <> '';
DELETE FROM user_settings WHERE key = 'acknowledged_release_tag';
