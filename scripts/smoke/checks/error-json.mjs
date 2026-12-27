import { expectError, loginSmokeOwner, queueApi } from '../lib.mjs';

export const name = 'error json';

export async function run() {
  await expectError('GET', '/api/does-not-exist', 404);
  await expectError('GET', queueApi('/does-not-exist'), 404);
  await expectError('GET', '/api/v1/anything', 404);
  const cookie = await loginSmokeOwner();
  await expectError('POST', '/api/platform/instances', 400, { cookie, body: { slug: 'admin' } });
  await expectError('POST', '/api/platform/password/change', 400, { cookie, body: {} });
  await expectError('POST', queueApi('/admin/queue/reorder'), 400, { cookie, body: { ordered_ids: 'x' } });
}
