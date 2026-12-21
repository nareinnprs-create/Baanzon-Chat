import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(ROOT, 'content', 'content.js'), 'utf8');

function loadContent(overrides = {}) {
  const listeners = [];
  const selection = '  selected text  ';
  const context = {
    URL: 'https://example.com/page',
    location: { href: 'https://example.com/page' },
    document: {
      title: 'Example Page',
      querySelector(selector) {
        return selector === 'meta[name="description"]'
          ? { content: 'A description' }
          : null;
      },
    },
    getSelection: () => ({ toString: () => selection }),
    chrome: { runtime: { onMessage: { addListener: (fn) => listeners.push(fn) } } },
    ...overrides,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, listeners };
}

test('content script answers PING and GET_CONTEXT', () => {
  const { context } = loadContent();
  const api = context.__baanzonContent;
  assert.deepEqual(JSON.parse(JSON.stringify(api.handleMessage({ type: 'BAANZON_PING' }))), { ok: true, version: 1 });
  const result = api.handleMessage({ type: 'BAANZON_GET_CONTEXT' });
  assert.equal(result.ok, true);
  assert.equal(result.context.title, 'Example Page');
  assert.equal(result.context.url, 'https://example.com/page');
  assert.equal(result.context.selection, 'selected text');
  assert.equal(result.context.description, 'A description');
});

test('content script ignores unknown messages', () => {
  const { context } = loadContent();
  assert.equal(context.__baanzonContent.handleMessage({ type: 'OTHER' }), null);
  assert.equal(context.__baanzonContent.handleMessage(null), null);
});

test('content script registers a chrome.runtime.onMessage listener and truncates long selections', () => {
  const { context, listeners } = loadContent({ getSelection: () => ({ toString: () => 'x'.repeat(9000) }) });
  assert.equal(listeners.length, 1);
  let response;
  const returned = listeners[0]({ type: 'BAANZON_GET_CONTEXT' }, {}, (value) => { response = value; });
  assert.equal(returned, false);
  assert.equal(response.ok, true);
  assert.equal(response.context.selection.length, 8000);
  assert.equal(listeners[0]({ type: 'UNKNOWN' }, {}, () => { throw new Error('should not respond'); }), false);
});

test('content script does not throw without chrome runtime and guards duplicate injection', () => {
  const first = loadContent({ chrome: undefined });
  assert.equal(typeof first.context.__baanzonContent.readContext, 'function');
  const { context } = loadContent();
  vm.runInContext(source, context);
  assert.equal(context.__baanzonContent.handleMessage({ type: 'BAANZON_PING' }).ok, true);
});
