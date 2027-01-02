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

it('lays out chart axis labels without overlap', async () => {
  const { layoutAxisLabels } = await loadEsm('shared/chartAxis.js');
  for (const width of [260, 300, 340, 390, 800]) {
    for (const n of [1, 7, 24, 30]) {
      const labels = Array.from({ length: n }, () => '12:00 PM');
      const xAt = (i) => 8 + (n > 1 ? (i * (width - 16)) / (n - 1) : (width - 16) / 2);
      const lefts = [...layoutAxisLabels(labels, xAt, width).values()];
      assert.ok(lefts.length >= (n > 1 ? 2 : 1));
      lefts.forEach((left, i) => {
        assert.ok(left >= 0 && left + 48 <= width);
        if (i) assert.ok(left >= lefts[i - 1] + 48);
      });
    }
  }
});

it('detects clicks that follow a local link', async () => {
  const { followsLocalLink } = await loadEsm('shared/externalLink.js');
  const click = (href, extra = {}, target = '') => ({
    button: 0,
    target: { closest: () => (href == null ? null : { target, getAttribute: () => href }) },
    ...extra
  });
  assert.equal(followsLocalLink(click('/account/settings?p=host')), true);
  assert.equal(followsLocalLink(click(null)), false);
  assert.equal(followsLocalLink(click('https://github.com', {}, '_blank')), false);
  assert.equal(followsLocalLink(click('#notes')), false);
  assert.equal(followsLocalLink(click('//example.com')), false);
  assert.equal(followsLocalLink(click('/account', { ctrlKey: true })), false);
});
