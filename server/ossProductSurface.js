/**
 * Routes and UI surfaces intentionally omitted from the default OSS build.
 * See docs/ACCESS_FLOWS.md and plans/SAAS_TO_OSS_MIGRATION.md locked exclusions.
 */

const SAAS_ONLY_PAGE_PATHS = new Set([
  '/terms',
  '/privacy',
  '/data-retention',
  '/hosting-policy',
  '/gallery',
  '/what-is',
  '/use-cases',
  '/compare',
  '/docs/public-api',
  '/docs/public-api/v1'
]);

const SAAS_ONLY_PAGE_PREFIXES = ['/docs/public-api/'];

function isSaasOnlyPagePath(pathname) {
  const normalized = (pathname || '').replace(/\/$/, '') || '/';
  if (SAAS_ONLY_PAGE_PATHS.has(normalized)) return true;
  if (SAAS_ONLY_PAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  // Integrator guest-auth handoff (Public API); not used in OSS.
  if (/\/guest-auth\/?$/.test(normalized)) return true;
  return false;
}

function guestLegalFooterEnabled() {
  return process.env.OSS_GUEST_LEGAL_FOOTER === '1' || process.env.OSS_GUEST_LEGAL_FOOTER === 'true';
}

module.exports = {
  SAAS_ONLY_PAGE_PATHS,
  isSaasOnlyPagePath,
  guestLegalFooterEnabled
};