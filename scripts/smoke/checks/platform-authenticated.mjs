import { assert, assertEq, assertKeys, expectStatus, expectError, loginSmokeOwner, smokeSlug } from '../lib.mjs';

export const name = 'platform authenticated';

export async function run() {
  const cookie = await loginSmokeOwner();
  const session = await expectStatus('GET', '/api/platform/session', 200, { cookie });
  assertEq(session.json.authenticated, true, 'authenticated');
  assertKeys(session.json.user, ['id', 'email', 'theme', 'compactMode', 'lastSeenReleaseNotesVersion']);
  assert(session.json.instances.some((i) => i.slug === smokeSlug()), 'smoke queue listed');

  const theme = await expectStatus('PUT', '/api/platform/theme', 200, { cookie, body: { theme: 'dark', compactMode: true } });
  assertEq(theme.json.theme, 'dark', 'theme');
  assertEq(theme.json.compactMode, true, 'compactMode');
  await expectStatus('PUT', '/api/platform/theme', 200, { cookie, body: { theme: 'system', compactMode: false } });
  await expectError('PUT', '/api/platform/theme', 400, { cookie, body: { compactMode: 'yes' } });

  await expectStatus('GET', '/api/platform/account/linked-services', 200, { cookie });
  await expectStatus('GET', '/api/platform/sessions', 200, { cookie });

  const releases = await expectStatus('GET', '/api/platform/releases/status', 200, { cookie });
  assertKeys(releases.json, ['repo', 'runningVersion', 'releases', 'releasesSinceAcknowledged', 'updateAvailable', 'settings', 'updater']);
  await expectError('POST', '/api/platform/releases/acknowledge', 400, { cookie, body: {} });
  await expectError('PATCH', '/api/platform/releases/settings', 400, { cookie, body: { autoUpdateEnabled: 'yes' } });
}
