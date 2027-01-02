-- Move the old queue theme preset to theme_enabled and active_theme, and drop retired keys.

INSERT INTO instance_config (instance_id, key, value)
SELECT instance_id, 'theme_enabled', 'true' FROM instance_config
WHERE key = 'queue_theme_preset' AND value IN ('sunset', 'ocean', 'berry')
ON CONFLICT (instance_id, key) DO NOTHING;

INSERT INTO instance_config (instance_id, key, value)
SELECT instance_id, 'active_theme', value FROM instance_config
WHERE key = 'queue_theme_preset' AND value IN ('sunset', 'ocean', 'berry')
ON CONFLICT (instance_id, key) DO NOTHING;

DELETE FROM instance_config WHERE key IN (
  'queue_theme_preset', 'admin_panel_url', 'admin_password', 'admin_password_hash', 'admin_totp_secret',
  'guest_whitelist_require_platform_account', 'donation_url', 'donation_banner_enabled', 'donation_footer_enabled'
);
