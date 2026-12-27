import { assertEq, assertKeys, expectStatus, expectError, loginSmokeOwner, queueApi } from '../lib.mjs';

export const name = 'instance admin';

const READS = ['/admin/devices', '/admin/pending-counts', '/admin/queue', '/admin/stats?range=24h', '/admin/songs?list=allow',
  '/admin/guest-whitelist', '/admin/client-url', '/config', '/prequeue/pending', '/auth/status'];

export async function run() {
  const anon = await expectStatus('GET', queueApi('/admin/session'), 200);
  assertEq(anon.json.authenticated, false, 'anonymous admin session');
  for (const path of READS) await expectError('GET', queueApi(path), 401);

  const cookie = await loginSmokeOwner();
  const session = await expectStatus('GET', queueApi('/admin/session'), 200, { cookie });
  assertEq(session.json.authenticated, true, 'owner admin session');
  for (const path of READS) await expectStatus('GET', queueApi(path), 200, { cookie });

  const config = await expectStatus('GET', queueApi('/config'), 200, { cookie });
  assertKeys(config.json, ['vote_bump_preview']);
  await expectError('PUT', queueApi('/config/not_a_key'), 400, { cookie, body: { value: 'x' } });
  await expectError('POST', queueApi('/admin/reset-all-data'), 400, { cookie, body: { confirmSlug: 'wrong' } });
}
