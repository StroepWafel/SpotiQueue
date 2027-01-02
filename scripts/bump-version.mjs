#!/usr/bin/env node
/**
 * Bump the program version.
 *   node scripts/bump-version.mjs patch|minor|major
 * package.json is the version the app reports when no release tag is known.
 * Release tags are v plus that version, which is what the updater installs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const BUMPS = new Set(['major', 'minor', 'patch']);
const FILES = [
  'package.json',
  'package-lock.json',
  'client/package.json',
  'client/package-lock.json',
  'admin/package.json',
  'admin/package-lock.json'
];

export function nextVersion(current, bump) {
  const match = VERSION_RE.exec(String(current || '').trim());
  if (!match) throw new Error(`Version ${current} is not major.minor.patch.`);
  if (!BUMPS.has(bump)) throw new Error('Bump must be major, minor, or patch.');
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

export function releaseTag(version) {
  return `v${version}`;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function setPackageVersion(file, current, next) {
  const data = readJson(file);
  if (data.version !== current) {
    throw new Error(`${path.basename(path.dirname(file))}/${path.basename(file)} version ${data.version} does not match ${current}.`);
  }
  data.version = next;
  if (data.packages && data.packages['']) {
    if (data.packages[''].version !== current) {
      throw new Error(`${file} lockfile version ${data.packages[''].version} does not match ${current}.`);
    }
    data.packages[''].version = next;
  }
  writeJson(file, data);
}

export function bumpVersionFiles(root, bump) {
  const pkgPath = path.join(root, 'package.json');
  const current = String(readJson(pkgPath).version || '');
  const next = nextVersion(current, bump);
  for (const rel of FILES) {
    setPackageVersion(path.join(root, rel), current, next);
  }
  return { current, next, tag: releaseTag(next) };
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  const bump = String(process.argv[2] || '').trim();
  const root = process.env.SPOTIQUEUE_ROOT || path.join(path.dirname(thisFile), '..');
  try {
    const result = bumpVersionFiles(root, bump);
    process.stdout.write(`${result.tag}\n`);
  } catch (err) {
    console.error(err.message || 'Could not bump the version.');
    process.exit(1);
  }
}
