import { assert, assertEq, expectStatus, isHtml, smokeSlug } from '../lib.mjs';

export const name = 'spa shells';

async function shell(path, status, assetPrefix) {
  const res = await expectStatus('GET', path, status);
  assert(isHtml(res) && res.raw.includes('id="root"'), `${path} is not an app shell`);
  assert(res.raw.includes(`${assetPrefix}assets/`), `${path} does not load ${assetPrefix}assets/`);
  const asset = res.raw.match(new RegExp(`${assetPrefix}assets/[^"]+\\.js`))?.[0];
  await expectStatus('GET', asset, 200);
}

export async function run() {
  const slug = smokeSlug();
  const root = await expectStatus('GET', '/', 302);
  assertEq(root.headers.location, `/${slug}`, 'root location');
  for (const path of ['/account/', '/account/login', '/account/settings?p=host&s=server', '/account/updates']) await shell(path, 200, '/account/');
  for (const path of [`/${slug}`, `/${slug}/bigscreen`, `/${slug}/songs`]) await shell(path, 200, '/');
  await shell(`/${slug}/admin?p=config&s=guests`, 200, '/_admin/');
  await shell('/no-such-queue', 404, '/');
  await shell('/no-such-queue/admin', 404, '/_admin/');
  const maintenance = await expectStatus('GET', '/maintenance.html', 200);
  assert(isHtml(maintenance), 'maintenance page');
}
