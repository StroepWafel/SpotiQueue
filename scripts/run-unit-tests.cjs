#!/usr/bin/env node
const { spawnSync } = require('child_process');
const path = require('path');

const glob = require('fs').readdirSync(path.join(__dirname, '..', 'tests')).filter((f) => f.endsWith('.test.js'));
const testFiles = glob.map((f) => path.join(__dirname, '..', 'tests', f));
const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  stdio: 'inherit',
  env: process.env
});
process.exit(result.status ?? 1);