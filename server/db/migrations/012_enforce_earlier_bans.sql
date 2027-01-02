-- Bans from before 008 were always enforced and have no track name.
-- Keep the blacklist on for those queues unless it was changed after 008.
UPDATE instance_config c SET value = 'true', updated_at = NOW()
WHERE c.key = 'song_blacklist_enabled' AND c.value = 'false'
  AND c.updated_at <= COALESCE((SELECT applied_at FROM schema_migrations WHERE name = '008_song_lists.sql'), NOW())
  AND EXISTS (
    SELECT 1 FROM banned_tracks b
    WHERE b.instance_id = c.instance_id AND b.source = 'manual' AND b.track_name IS NULL
      AND b.created_at <= 1 + EXTRACT(EPOCH FROM COALESCE((SELECT applied_at FROM schema_migrations WHERE name = '008_song_lists.sql'), NOW()))
  );
