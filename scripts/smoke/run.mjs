import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'checks');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();

let failed = 0;
for (const file of files) {
  const suite = await import(pathToFileURL(path.join(dir, file)).href);
  try {
    await suite.run();
    console.log(`ok   ${suite.name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${suite.name}: ${err.message || err}`);
  }
}
if (failed) {
  console.error(`\n${failed} smoke suite(s) failed`);
  process.exit(1);
}
console.log(`\nAll ${files.length} smoke suites passed`);
