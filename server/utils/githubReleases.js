const axios = require('axios');
const { compareVersions, normalizeTag, getRecordedVersion, getCheckoutRelease, getRunningCommit, readPackageVersion } = require('./ossVersion');

const DEFAULT_REPO = 'stroepwafel/spotiqueue';
const RELEASE_CACHE_MS = 10 * 60 * 1000;
const REFRESH_MIN_MS = 15 * 1000;

function resolveRepo() {
  const fromEnv = String(process.env.OSS_GITHUB_REPO || process.env.GITHUB_REPO || '').trim();
  return /^[\w.-]+\/[\w.-]+$/.test(fromEnv) ? fromEnv : DEFAULT_REPO;
}

function parseMockReleases() {
  const raw = process.env.OSS_RELEASE_MOCK_JSON;
  if (!raw || !String(raw).trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return null;
  }
}

function mapRelease(row) {
  const tag = row.tag_name || row.tag || '';
  return {
    tag,
    name: row.name || tag,
    body: row.body || '',
    publishedAt: row.published_at || row.publishedAt || null,
    htmlUrl: row.html_url || row.htmlUrl || '',
    prerelease: !!row.prerelease
  };
}

function sortReleases(rows) {
  return rows
    .filter((row) => row && !row.draft)
    .map(mapRelease)
    .filter((r) => r.tag && !r.prerelease)
    .sort((a, b) => compareVersions(b.tag, a.tag));
}

function githubGet(pathname, params) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'SpotiQueue-OSS' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return axios.get(`https://api.github.com/repos/${resolveRepo()}${pathname}`, { params, headers, timeout: 15000 });
}

const cache = new Map();

async function cached(key, refresh, load) {
  const fullKey = `${resolveRepo()}:${key}`;
  const hit = cache.get(fullKey);
  if (hit && Date.now() - hit.at < (refresh ? REFRESH_MIN_MS : RELEASE_CACHE_MS)) return hit.value;
  const value = await load();
  cache.set(fullKey, { at: Date.now(), value });
  return value;
}

async function fetchGithubReleases(limit = 30, { refresh = false } = {}) {
  const mock = parseMockReleases();
  if (mock) return sortReleases(mock);
  return cached(`releases:${limit}`, refresh, async () => {
    const res = await githubGet('/releases', { per_page: Math.min(limit, 100) });
    return sortReleases(Array.isArray(res.data) ? res.data : []);
  });
}

/** The newest commit on the main branch. */
async function fetchMainCommit({ refresh = false } = {}) {
  if (parseMockReleases()) return '';
  return cached('main', refresh, async () => {
    const res = await githubGet('/commits/main');
    const sha = String(res.data?.sha || '');
    return /^[0-9a-f]{40}$/.test(sha) ? sha : '';
  });
}

const containedCache = new Map();

/** Whether `commit` contains the release `tag`. Null when GitHub does not know the commit. */
async function commitContainsTag(commit, tag) {
  const key = `${resolveRepo()}:${commit}:${tag}`;
  if (containedCache.has(key)) return containedCache.get(key);
  let contained;
  try {
    const res = await githubGet(`/compare/${encodeURIComponent(tag)}...${commit}`, { per_page: 1 });
    contained = res.data?.status === 'identical' || res.data?.status === 'ahead';
  } catch (err) {
    if (err.response?.status !== 404) throw err;
    contained = null;
  }
  containedCache.set(key, contained);
  return contained;
}

/** The newest published release contained in `commit`, found by binary search. */
async function findContainedRelease(commit, releases) {
  const newest = await commitContainsTag(commit, releases[0].tag);
  if (newest === null) return '';
  if (newest) return releases[0].tag;
  let lo = 1;
  let hi = releases.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const contained = await commitContainsTag(commit, releases[mid].tag);
    if (contained === null) return '';
    if (contained) hi = mid;
    else lo = mid + 1;
  }
  return releases[lo]?.tag || '';
}

/** The running version, taken from the newest release this commit contains when that is known. */
async function resolveRunningVersion(releases = []) {
  const recorded = getRecordedVersion();
  if (recorded) return recorded;
  const commit = getRunningCommit();
  if (commit && releases.length && !parseMockReleases()) {
    const sorted = [...releases].sort((a, b) => compareVersions(b.tag, a.tag));
    try {
      const tag = await findContainedRelease(commit, sorted);
      if (tag) return normalizeTag(tag);
    } catch {
      // Fall back to the local checkout.
    }
  }
  return normalizeTag(getCheckoutRelease()) || readPackageVersion();
}

function releasesNewerThan(releases, acknowledgedTag) {
  const ack = normalizeTag(acknowledgedTag);
  if (!ack) return [...releases];
  return releases.filter((r) => compareVersions(r.tag, ack) > 0);
}

function pickLatestRelease(releases) {
  if (!releases.length) return null;
  return [...releases].sort((a, b) => compareVersions(b.tag, a.tag))[0];
}

module.exports = {
  fetchGithubReleases,
  fetchMainCommit,
  resolveRunningVersion,
  releasesNewerThan,
  pickLatestRelease,
  resolveRepo
};
