const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ALLOWED_INSTANCE_CONFIG_KEYS, validateQueueUrl, validateConfigValue } = require('../utils/configValidation');
const { DEFAULT_INSTANCE_CONFIG } = require('../db');

describe('config validation', () => {
  it('allows every seeded key', () => {
    for (const { key, value } of DEFAULT_INSTANCE_CONFIG) {
      assert.ok(ALLOWED_INSTANCE_CONFIG_KEYS.has(key), key);
      assert.equal(validateConfigValue(key, value), null, key);
    }
  });

  it('rejects unknown keys and invalid values', () => {
    assert.equal(validateConfigValue('admin_panel_url', '/x').code, 'unknown_config_key');
    assert.equal(validateConfigValue('require_google_auth', 'maybe').code, 'invalid_guest_auth_mode');
    assert.equal(validateConfigValue('custom_themes', '{}').code, 'custom_themes_invalid');
    assert.ok(validateConfigValue('active_theme', 'Bad Theme'));
    assert.ok(validateConfigValue('vote_bump_growth', '0.5'));
  });

  it('limits queue URLs to this install', () => {
    const site = 'https://queue.example.org';
    assert.equal(validateQueueUrl('', site).ok, true);
    assert.equal(validateQueueUrl('/party', site).ok, true);
    assert.equal(validateQueueUrl('https://queue.example.org/party', site).ok, true);
    assert.equal(validateQueueUrl('https://www.queue.example.org/party', site).ok, true);
    assert.equal(validateQueueUrl('http://queue.example.org/party', site).ok, false);
    assert.equal(validateQueueUrl('https://evil.example.com/party', site).ok, false);
    assert.equal(validateQueueUrl('javascript:alert(1)', site).ok, false);
    assert.equal(validateQueueUrl('//evil.example.com', site).ok, false);
    assert.equal(validateQueueUrl('/party\\x', site).ok, false);
    assert.equal(validateQueueUrl(`/${'a'.repeat(600)}`, site).code, 'queue_url_too_long');
    const lan = 'http://192.168.1.20:3000';
    assert.equal(validateQueueUrl('http://192.168.1.20:3000/party', lan).ok, true);
    assert.equal(validateQueueUrl('http://192.168.1.21/party', lan).ok, false);
  });
});
