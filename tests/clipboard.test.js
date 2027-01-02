const test = require('node:test');
const assert = require('node:assert');

function installDom(t, { secure = false, clipboard, execResult = true } = {}) {
  const saved = ['window', 'navigator', 'document'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const state = { commands: [], children: [] };
  const document = {
    activeElement: null,
    body: { appendChild: (el) => state.children.push(el) },
    createElement: () => ({
      style: {},
      setAttribute() {},
      focus() {},
      select() {},
      setSelectionRange() {},
      remove() { state.children.splice(state.children.indexOf(this), 1); }
    }),
    execCommand: (cmd) => {
      state.commands.push([cmd, state.children[0]?.value]);
      return execResult;
    }
  };
  const values = {
    window: { isSecureContext: secure, getSelection: () => null },
    navigator: { clipboard },
    document
  };
  for (const [k, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  }
  t.after(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  });
  return state;
}

test('copyText uses the Clipboard API in secure contexts', async (t) => {
  const { copyText } = await import('../shared/clipboard.js');
  const written = [];
  const dom = installDom(t, { secure: true, clipboard: { writeText: async (v) => written.push(v) } });
  assert.equal(await copyText('hello'), true);
  assert.deepEqual(written, ['hello']);
  assert.equal(dom.commands.length, 0);
});

test('copyText falls back to a textarea on insecure origins', async (t) => {
  const { copyText } = await import('../shared/clipboard.js');
  const dom = installDom(t);
  assert.equal(await copyText('hello'), true);
  assert.deepEqual(dom.commands, [['copy', 'hello']]);
  assert.equal(dom.children.length, 0);
});

test('copyText falls back when the Clipboard API rejects', async (t) => {
  const { copyText } = await import('../shared/clipboard.js');
  const dom = installDom(t, { secure: true, clipboard: { writeText: async () => { throw new Error('denied'); } } });
  assert.equal(await copyText('hello'), true);
  assert.equal(dom.commands.length, 1);
});

test('copyText reports failure when nothing works', async (t) => {
  const { copyText } = await import('../shared/clipboard.js');
  const dom = installDom(t, { execResult: false });
  assert.equal(await copyText('hello'), false);
  assert.equal(dom.children.length, 0);
});
