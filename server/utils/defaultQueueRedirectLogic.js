/** user_settings / platform_settings key for an explicit default queue (instance UUID). */
const DEFAULT_INSTANCE_ID_KEY = 'default_instance_id';

/**
 * Pure: pick slug from preferred instance vs fallback oldest.
 * @param {{ preferred?: { slug?: string } | null, oldest?: { slug?: string } | null }}
 */
function resolveSlugFromCandidates({ preferred, oldest }) {
  const pick = preferred?.slug ? preferred : oldest;
  return pick?.slug ? String(pick.slug) : null;
}

/**
 * Pure: map resolved slug to redirect path.
 * @param {string | null | undefined} slug
 */
function rootRedirectPath(slug) {
  const normalized = String(slug || '').trim();
  if (!normalized) return '/account/';
  return `/${normalized}`;
}

module.exports = {
  DEFAULT_INSTANCE_ID_KEY,
  resolveSlugFromCandidates,
  rootRedirectPath
};