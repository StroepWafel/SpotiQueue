import { assert, assertEq, assertKeys, cookiesFrom, expectStatus, expectError, queueApi } from '../lib.mjs';

export const name = 'instance public';

export async function run() {
  const config = await expectStatus('GET', queueApi('/config/public'), 200);
  assertKeys(config.json, ['instance_name', 'theme', 'voting_enabled']);

  const queue = await expectStatus('GET', queueApi('/queue/current'), 200);
  assertKeys(queue.json, ['currently_playing', 'queue', 'spotify']);
  assert(Array.isArray(queue.json.queue), 'queue is a list');

  const now = await expectStatus('GET', queueApi('/now-playing'), 200);
  assertKeys(now.json, ['track', 'server_time']);

  const votes = await expectStatus('GET', queueApi('/queue/votes'), 200);
  assertKeys(votes.json, ['votes', 'userVotes', 'enabled']);

  const fp = await expectStatus('POST', queueApi('/fingerprint/generate'), 200, { body: {} });
  const cookie = cookiesFrom(fp);
  assert(cookie.includes('fingerprint_id='), 'fingerprint cookie');
  await expectStatus('POST', queueApi('/fingerprint/validate'), 200, { cookie, body: {} });

  for (const provider of ['google', 'github', 'discord']) {
    const status = await expectStatus('GET', queueApi(`/${provider}/status`), 200, { cookie });
    assertEq(status.json.linked, false, `${provider} linked`);
  }

  const missing = await expectError('GET', '/no-such-queue/api/config/public', 404);
  assertEq(missing.json.error, 'Instance not found', 'unknown queue');
}
