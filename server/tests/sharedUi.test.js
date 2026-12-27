const { it } = require('node:test');
const assert = require('node:assert/strict');
const { loadEsm } = require('./helpers/esm');

it('detects links that leave this install', async () => {
  const L = await loadEsm('shared/externalLink.js');
  assert.equal(L.isOffSiteHref('https://github.com/x', 'party.lan:3000'), true);
  assert.equal(L.isOffSiteHref('http://party.lan:3000/q', 'party.lan:3000'), false);
  for (const href of ['/q', '#a', 'mailto:a@b.c', '']) assert.equal(L.isOffSiteHref(href, 'h'), false);
  assert.deepEqual(L.externalLinkProps('/q'), {});
  assert.equal(L.externalLinkProps('/q', { openInNewTab: true }).rel, 'noopener noreferrer');
});

it('formats display dates', async () => {
  const D = await loadEsm('shared/formatDate.js');
  assert.equal(D.formatDisplayDate(new Date(2026, 0, 5)), '05/01/2026');
  assert.equal(D.formatDisplayDate(null), 'None');
  assert.equal(D.formatDisplayDateTimeFromUnixSeconds('x'), 'None');
});
