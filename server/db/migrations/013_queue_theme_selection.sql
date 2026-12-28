-- The selected theme is now always applied. Queues that had the theme turned off keep the SpotiQueue look.
UPDATE instance_config c SET value = 'spotiqueue', updated_at = NOW()
WHERE c.key = 'active_theme' AND c.value <> 'spotiqueue'
  AND NOT EXISTS (
    SELECT 1 FROM instance_config e
    WHERE e.instance_id = c.instance_id AND e.key = 'theme_enabled' AND e.value = 'true'
  );

DELETE FROM instance_config WHERE key = 'theme_enabled';
