#!/usr/bin/env node
import fs from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const PACKAGES = [
  { label: 'root', cwd: REPO_ROOT },
  { label: 'client', cwd: path.join(REPO_ROOT, 'client') },
  { label: 'admin', cwd: path.join(REPO_ROOT, 'admin') },
  { label: 'auth', cwd: path.join(REPO_ROOT, 'auth') },
];

function auditOne({ label, cwd, includeDev }) {
  const args = includeDev ? ['audit', '--json'] : ['audit', '--omit=dev', '--json'];
  const result = spawnSync('npm', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    shell: process.platform === 'win32'
  });
  let data = {};
  try {
    data = JSON.parse(result.stdout || '{}');
  } catch {
    return {
      label,
      ok: false,
      parseError: true,
      stderr: (result.stderr || '').slice(0, 300)
    };
  }
  const meta = data.metadata?.vulnerabilities || {};
  return {
    label,
    ok: result.status === 0,
    exitCode: result.status,
    critical: meta.critical || 0,
    high: meta.high || 0,
    moderate: meta.moderate || 0,
    low: meta.low || 0
  };
}

function main() {
  const includeDev =
    process.argv.includes('--include-dev') || process.env.NPM_AUDIT_INCLUDE_DEV === '1';
  const onlyRoot = process.env.NPM_AUDIT_CI_ROOT_ONLY === '1';
  const npmShell = process.platform === 'win32';
  const targets = onlyRoot ? [PACKAGES[0]] : PACKAGES.filter((p) => {
    try {
      return (
        spawnSync('npm', ['--version'], { cwd: p.cwd, encoding: 'utf8', shell: npmShell }).status
        === 0
      );
    } catch {
      return false;
    }
  });

  // Production CI: zero high/critical. Full tree (dev): Tailwind 3.x pulls in braces
  // GHSA-vfj7-8cjw-p6xm with no semver fix until Tailwind 4 (dev/build only, not shipped).
  const defaultMaxHigh = includeDev ? 5 : 0;
  const maxHigh = parseInt(process.env.NPM_AUDIT_CI_MAX_HIGH ?? String(defaultMaxHigh), 10);
  const maxCritical = parseInt(process.env.NPM_AUDIT_CI_MAX_CRITICAL || '0', 10);

  let failed = false;
  for (const pkg of targets) {
    const lock = path.join(pkg.cwd, 'package-lock.json');
    try {
      if (!onlyRoot && !fs.existsSync(lock)) continue;
    } catch {
      continue;
    }
    const r = auditOne({ ...pkg, includeDev });
    if (r.parseError) {
      console.error(`[npm-audit-ci] ${pkg.label}: could not parse audit JSON`);
      failed = true;
      continue;
    }
    console.log(
      `[npm-audit-ci] ${pkg.label}: critical=${r.critical} high=${r.high} moderate=${r.moderate} low=${r.low}`
    );
    if (r.critical > maxCritical || r.high > maxHigh) {
      failed = true;
    }
  }

  if (failed) {
    console.error('[npm-audit-ci] Failing: critical/high above threshold');
    process.exit(1);
  }
  console.log(`[npm-audit-ci] OK${includeDev ? ' (including devDependencies)' : ''}`);
}

main();
