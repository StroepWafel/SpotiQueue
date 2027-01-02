#!/usr/bin/env node
const { spawnSync } = require('child_process');
const path = require('path');

const fs = require('fs');
const roots = [
  path.join(__dirname, '..', 'tests'),
  path.join(__dirname, '..', 'server', 'tests')
];
const testFiles = roots.flatMap((dir) => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f));
});
const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  stdio: 'inherit',
  env: process.env
});
process.exit(result.status ?? 1);