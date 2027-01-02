#!/usr/bin/env node
/**
 * Minimal HTTP stub for deploy downtime. Serves maintenance HTML on PORT
 * so visitors still get a friendly page while the real unit is stopped.
 */
import http from 'node:http';
import maintenance from '../server/utils/maintenance.js';

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.MAINTENANCE_BIND || '127.0.0.1';

const html = maintenance.readMaintenanceHtml();

const server = http.createServer((req, res) => {
  const url = req.url?.split('?')[0] || '/';

  if (url === '/api/health') {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: false,
      maintenance: true,
      error: 'SpotiQueue is updating. Please try again in a couple of minutes.'
    }));
    return;
  }

  if (maintenance.isApiPath(url)) {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      error: 'SpotiQueue is updating. Please try again in a couple of minutes.',
      code: 'maintenance',
      maintenance: true
    }));
    return;
  }

  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
});

server.listen(PORT, HOST, () => {
  process.stdout.write(`maintenance stub listening on http://${HOST}:${PORT}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
