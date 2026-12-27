const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('runtime', () => {
  const saved = {};

  function snap(keys) {
    for (const key of keys) {
      saved[key] = process.env[key];
    }
  }

  function restore() {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  before(() => {
    snap(['NODE_ENV', 'BASE_DOMAIN', 'ALLOW_INSECURE_DEV', 'SESSION_SECRET', 'ENCRYPTION_KEY', 'PUBLIC_ORIGIN']);
    delete process.env.PUBLIC_ORIGIN;
  });

  after(() => restore());

  function loadRuntime() {
    delete require.cache[require.resolve('../utils/runtime')];
    return require('../utils/runtime');
  }

  it('isHardenedRuntime when NODE_ENV=production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_INSECURE_DEV;
    delete process.env.BASE_DOMAIN;
    const runtime = loadRuntime();
    assert.equal(runtime.isHardenedRuntime(), true);
  });

  it('isHardenedRuntime when BASE_DOMAIN set without insecure flag', () => {
    process.env.NODE_ENV = 'development';
    process.env.BASE_DOMAIN = 'example.com';
    delete process.env.ALLOW_INSECURE_DEV;
    const runtime = loadRuntime();
    assert.equal(runtime.isHardenedRuntime(), true);
  });

  it('allowInsecureDev disables hardening even with BASE_DOMAIN', () => {
    process.env.NODE_ENV = 'development';
    process.env.BASE_DOMAIN = 'example.com';
    process.env.ALLOW_INSECURE_DEV = '1';
    const runtime = loadRuntime();
    assert.equal(runtime.allowInsecureDev(), true);
    assert.equal(runtime.isHardenedRuntime(), false);
  });

  it('assertHardenedSecrets throws when secrets missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    delete process.env.ENCRYPTION_KEY;
    delete process.env.ALLOW_INSECURE_DEV;
    const runtime = loadRuntime();
    assert.throws(() => runtime.assertHardenedSecrets(), /SESSION_SECRET/);
  });

  it('assertHardenedSecrets passes when secrets present', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'unit-test-session-secret';
    process.env.ENCRYPTION_KEY = 'unit-test-encryption-key-32chars!!';
    const runtime = loadRuntime();
    assert.doesNotThrow(() => runtime.assertHardenedSecrets());
  });

  it('isHardenedRuntime when PUBLIC_ORIGIN is set', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_INSECURE_DEV;
    delete process.env.BASE_DOMAIN;
    process.env.PUBLIC_ORIGIN = 'https://queue.example.org';
    assert.equal(loadRuntime().isHardenedRuntime(), true);
    delete process.env.PUBLIC_ORIGIN;
  });
});
