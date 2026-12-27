const axios = require('axios');
const { compareVersions, normalizeTag } = require('./ossVersion');

const DEFAULT_REPO = 'stroepwafel/spotiqueue';

function resolveRepo() {
  const fromEnv = process.env.OSS_GITHUB_REPO || process.env.GITHUB_REPO;
  return (fromEnv && String(fromEnv).trim()) || DEFAULT_REPO;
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
  return {
    tag: row.tag_name || row.tag || '',
    name: row.name || row.tag_name || '',
    body: row.body || '',
    publishedAt: row.published_at || row.publishedAt || null,
    htmlUrl: row.html_url || row.htmlUrl || '',
    prerelease: !!row.prerelease
  };
}

async function fetchGithubReleases(limit = 10) {
  const mock = parseMockReleases();
  if (mock) {
    return mock.map(mapRelease).filter((r) => r.tag);
  }

  const repo = resolveRepo();
  const url = `https://api.github.com/repos/${repo}/releases`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SpotiQueue-OSS'
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await axios.get(url, {
    params: { per_page: Math.min(limit, 30) },
    headers,
    timeout: 15000
  });
  return (res.data || []).map(mapRelease).filter((r) => r.tag && !r.prerelease);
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
  releasesNewerThan,
  pickLatestRelease,
  resolveRepo
};