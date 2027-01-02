import fs from 'fs';
import { waitForHealth } from './lib.mjs';

const LOG_PATH = process.env.SMOKE_SERVER_LOG || '/tmp/spotiqueue-smoke-server.log';
const PID_PATH = process.env.SMOKE_SERVER_PID || '/tmp/spotiqueue-smoke-server.pid';

function pidAlive() {
  try {
    const pid = Number(fs.readFileSync(PID_PATH, 'utf8').trim());
    if (!Number.isFinite(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

function dumpLog() {
  try {
    const raw = fs.readFileSync(LOG_PATH, 'utf8');
    const tail = raw.length > 12000 ? raw.slice(-12000) : raw;
    console.error('---- server log (tail) ----');
    console.error(tail || '(empty)');
  } catch {
    console.error(`(no log at ${LOG_PATH})`);
  }
}

async function main() {
  const deadline = Date.now() + (Number(process.env.SMOKE_BOOT_TIMEOUT_MS) || 120_000);
  let lastErr = null;

  while (Date.now() < deadline) {
    const alive = pidAlive();
    if (alive === null && fs.existsSync(PID_PATH)) {
      console.error('Server process exited before /api/health was ready.');
      dumpLog();
      process.exit(1);
    }
    try {
      await waitForHealth({ timeoutMs: 5_000, intervalMs: 500 });
      console.log('Server ready (/api/health ok).');
      process.exit(0);
    } catch (err) {
      lastErr = err;
    }
  }

  console.error(lastErr?.message || lastErr || 'Timed out waiting for server');
  dumpLog();
  process.exit(1);
}

main().catch((err) => {
  console.error(err?.message || err);
  dumpLog();
  process.exit(1);
});
