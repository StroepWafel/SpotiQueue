const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');

test('System settings URL parameters', async () => {
  const { normalizeSettingsParams, selectSettingsTab, SETTINGS_TABS } = await loadEsm('auth/src/lib/settingsTabs.js');
  assert.equal(normalizeSettingsParams('?p=nope&x=1').toString(), 'p=spotify&x=1');
  assert.equal(normalizeSettingsParams('').toString(), 'p=spotify');
  assert.equal(normalizeSettingsParams('?p=host&s=smtp').toString(), 'p=host');
  assert.equal(normalizeSettingsParams('?p=security&s=security-keys').toString(), 'p=security&s=security-keys');
  assert.equal(selectSettingsTab('?p=spotify&s=queues&connected=1&slug=a&x=1', 'email').toString(), 'p=email&x=1');
  assert.deepEqual(SETTINGS_TABS.map((t) => t.id), ['spotify', 'linked-services', 'security', 'sessions', 'oauth', 'email', 'host', 'accessibility']);
});

test('admin return paths keep case and query strings', async () => {
  const { safeAdminReturn, safeNext } = await loadEsm('auth/src/lib/loginReturn.js');
  for (const ok of ['/party/admin', '/Party/admin?p=config&s=guests', '/party/admin/?q=a%20b.c#top']) assert.equal(safeAdminReturn(ok), ok);
  for (const bad of ['//evil.com/admin', '/party', '/party/admin/../x', 'https://evil.com/party/admin', '/party\\admin', '/party/admin?x=\n']) {
    assert.equal(safeAdminReturn(bad), null, bad);
  }
  assert.equal(safeNext('/settings?p=host&s=server'), '/settings?p=host&s=server');
  assert.equal(safeNext('/settings/?p=oauth&s=github'), '/settings/?p=oauth&s=github');
  assert.equal(safeNext('//evil.com'), '/dashboard');
});

test('theme changes fade unless motion is reduced', async () => {
  const { applyAccountThemeToDocument } = await loadEsm('shared/applyAccountTheme.js');
  const classes = new Set(['light']);
  const classList = {
    add: (c) => classes.add(c),
    remove: (...cs) => cs.forEach((c) => classes.delete(c)),
    contains: (c) => classes.has(c)
  };
  let reduced = false;
  global.document = { documentElement: { classList, offsetHeight: 0 } };
  global.window = { matchMedia: () => ({ matches: reduced }), setTimeout: () => 1, clearTimeout: () => {} };
  global.requestAnimationFrame = () => 0;
  try {
    applyAccountThemeToDocument('light', false);
    assert.equal(classes.has('theme-transition'), false);
    applyAccountThemeToDocument('dark', false);
    assert.equal(classes.has('theme-transition'), true);
    reduced = true;
    applyAccountThemeToDocument('light', false);
    assert.equal(classes.has('theme-transition'), false);
    assert.equal(classes.has('theme-switching'), true);
  } finally {
    delete global.document;
    delete global.window;
    delete global.requestAnimationFrame;
  }
});

test('pending TOTP tokens are signed and single use', () => {
  process.env.SESSION_SECRET ||= 'unit-secret-unit-secret-unit-secret';
  const { createPendingTotpToken, verifyPendingTotpToken, resolvePendingTotpChallenge } = require('../utils/pendingTotpToken');
  const token = createPendingTotpToken('user-1', { remember: true });
  assert.equal(verifyPendingTotpToken(`${token}x`), null);
  const challenge = resolvePendingTotpChallenge({ body: { totpChallenge: token } });
  assert.equal(challenge.userId, 'user-1');
  assert.equal(challenge.remember, true);
  assert.equal(challenge.consume(), true);
  assert.equal(resolvePendingTotpChallenge({ body: { totpChallenge: token } }).ok, false);
});
