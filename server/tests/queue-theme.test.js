const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveQueueThemeVars, listQueueThemePresets } = require('../../shared/queueTheme.cjs');

test('listQueueThemePresets includes built-ins', () => {
  const presets = listQueueThemePresets();
  assert.ok(presets.some((p) => p.id === 'default'));
  assert.ok(presets.some((p) => p.id === 'sunset'));
});

test('resolveQueueThemeVars falls back for unknown preset', () => {
  const resolved = resolveQueueThemeVars('not-a-real-theme', 'light');
  assert.equal(resolved.presetId, 'default');
  assert.ok(resolved.vars['--queue-bg']);
});