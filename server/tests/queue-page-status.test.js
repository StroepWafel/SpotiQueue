const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const express = require('express');
const { sendQueuePage } = require('../createOssApp');
const { instanceExists } = require('../middleware/instanceResolver');

describe('queue page status', () => {
  let server;
  let origin;

  before(async () => {
    const app = express();
    const index = path.join(__dirname, '../../client/index.html');
    const exists = async (slug) => {
      if (slug === 'broken') throw new Error('db down');
      return slug === 'party';
    };
    app.get('/:instanceSlug', sendQueuePage(index, exists));
    app.use((err, req, res, next) => res.status(500).end());
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it('serves existing queues with 200', async () => {
    const res = await fetch(`${origin}/party`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<html/i);
  });

  it('serves the page shell with 404 for missing queues', async () => {
    const res = await fetch(`${origin}/nonexistentid`);
    assert.equal(res.status, 404);
    assert.match(await res.text(), /<html/i);
  });

  it('keeps 404 on revalidation', async () => {
    const first = await fetch(`${origin}/party`);
    await first.text();
    const res = await fetch(`${origin}/nonexistentid`, { headers: { 'If-None-Match': first.headers.get('etag') } });
    assert.equal(res.status, 404);
    await res.text();
  });

  it('passes lookup errors on', async () => {
    const res = await fetch(`${origin}/broken`);
    assert.equal(res.status, 500);
  });

  it('treats invalid and reserved slugs as missing', async () => {
    assert.equal(await instanceExists('x'), false);
    assert.equal(await instanceExists('robots.txt'), false);
    assert.equal(await instanceExists(''), false);
  });
});
