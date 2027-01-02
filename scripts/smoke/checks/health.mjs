import { assertEq, assertKeys, expectStatus } from '../lib.mjs';

export const name = 'health and status';

export async function run() {
  const res = await expectStatus('GET', '/api/health', 200);
  assertKeys(res.json, ['ok', 'maintenance', 'mode', 'hardened', 'origin']);
  assertEq(res.json.ok, true, 'health.ok');
  assertEq(res.json.maintenance, false, 'health.maintenance');
  assertEq(res.json.mode, 'production', 'health.mode');
  assertEq(res.json.hardened, true, 'health.hardened');

  const status = await expectStatus('GET', '/api/status', 200);
  assertKeys(status.json, ['ok', 'checkedAt', 'services']);
  assertEq(status.json.services.database?.ok, true, 'status database');
}
