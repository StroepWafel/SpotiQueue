import { assertEq, assertKeys, expectStatus, expectError, smokeSlug } from '../lib.mjs';

export const name = 'platform public';

export async function run() {
  const config = await expectStatus('GET', '/api/platform/public-config', 200);
  assertKeys(config.json, ['oss', 'accountPath', 'minPasswordLength', 'rememberDays', 'resetDelivery', 'oauth']);
  assertEq(config.json.minPasswordLength, 8, 'minPasswordLength');

  const session = await expectStatus('GET', '/api/platform/session', 200);
  assertEq(session.json.authenticated, false, 'session.authenticated');
  assertEq(session.json.bootstrapAllowed, false, 'session.bootstrapAllowed');

  await expectError('POST', '/api/platform/bootstrap', 403, { body: { email: 'other@ci.local', password: 'another-password' } });
  await expectError('POST', '/api/platform/login/email', 401, { body: { email: 'nobody@ci.local', password: 'wrong-password' } });
  for (const path of ['/api/platform/instances', '/api/platform/releases/status', '/api/platform/account/linked-services', '/api/platform/sessions']) {
    await expectError('GET', path, 401);
  }
  await expectError('POST', '/api/platform/releases/github-webhook', 401, { body: { ref: 'refs/heads/main' } });

  const root = await expectStatus('GET', '/api/public/root-redirect', 200);
  assertEq(root.json.redirect, `/${smokeSlug()}`, 'root redirect');
}
