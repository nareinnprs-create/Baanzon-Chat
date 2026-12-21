import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUICK_PROMPTS,
  buildRequestMessages,
  buildUserMessage,
  composeTextWithContext,
  createSseParser,
  extractAssistantText,
  extractErrorMessage,
  formatPageContext,
  hasPageContext,
  parseModelsResponse,
  sanitizePageContext,
} from '../lib/protocol.js';

test('sanitizePageContext caps lengths and drops unsafe URLs', () => {
  const context = sanitizePageContext({
    title: 'x'.repeat(500),
    url: 'javascript:alert(1)',
    selection: 'y'.repeat(9000),
    description: 'z'.repeat(600),
  });
  assert.equal(context.title.length, 300);
  assert.equal(context.url, '');
  assert.equal(context.selection.length, 8000);
  assert.equal(context.description.length, 500);
  const ok = sanitizePageContext({ title: 'Docs', url: 'https://example.com/a?b=1#c', selection: '  hi  ' });
  assert.equal(ok.url, 'https://example.com/a?b=1#c');
  assert.equal(ok.selection, 'hi');
  assert.equal(hasPageContext(ok), true);
  assert.equal(hasPageContext(sanitizePageContext({})), false);
  assert.equal(hasPageContext(null), false);
});

test('formatPageContext and composeTextWithContext', () => {
  assert.equal(formatPageContext({}), '');
  const block = formatPageContext({ title: 'Docs', url: 'https://example.com', selection: 'hello' });
  assert.match(block, /^Page context:/);
  assert.match(block, /Title: Docs/);
  assert.match(block, /Selected text:\nhello/);
  assert.equal(composeTextWithContext('What?', {}), 'What?');
  assert.match(composeTextWithContext('What?', { title: 'Docs' }), /Question: What\?$/);
});

test('buildUserMessage attaches screenshots only when valid', () => {
  const plain = buildUserMessage('Hi', {}, {});
  assert.deepEqual(plain, { role: 'user', content: 'Hi' });
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const withShot = buildUserMessage('Hi', { title: 'T' }, { screenshotDataUrl: png });
  assert.ok(Array.isArray(withShot.content));
  assert.equal(withShot.content[1].image_url.url, png);
  const bad = buildUserMessage('Hi', {}, { screenshotDataUrl: 'data:text/html;base64,PHNjcmlwdD4=' });
  assert.equal(typeof bad.content, 'string');
});

test('buildRequestMessages keeps history text-only and bounded', () => {
  const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  history.push({ role: 'system', content: 'ignored' }, { role: 'user', content: 42 });
  const messages = buildRequestMessages(history, 'now', {}, {});
  assert.equal(messages[0].role, 'system');
  assert.equal(messages.length, 22);
  assert.equal(messages.at(-1).content, 'now');
});

test('createSseParser handles chunk boundaries, CRLF, comments and multi-line data', () => {
  const events = [];
  const parser = createSseParser((data) => events.push(data));
  parser.feed('data: {"a"');
  parser.feed(':1}\r\n\r\n: keepalive\n\ndata: line1\ndata: line2\n\n');
  parser.feed('data: tail\n\n');
  parser.end();
  assert.deepEqual(events, ['{"a":1}', 'line1\nline2', 'tail']);
});

test('extractAssistantText supports deltas, full messages and content arrays', () => {
  assert.equal(extractAssistantText({ choices: [{ delta: { content: 'Hel' } }] }), 'Hel');
  assert.equal(extractAssistantText({ choices: [{ delta: { content: [{ type: 'text', text: 'lo' }] } }] }), 'lo');
  assert.equal(extractAssistantText({ choices: [{ message: { content: 'Done' } }] }), 'Done');
  assert.equal(extractAssistantText({}), '');
  assert.equal(extractAssistantText(null), '');
});

test('extractErrorMessage and parseModelsResponse', () => {
  assert.equal(extractErrorMessage({ error: { message: 'Invalid API key' } }, 'x'), 'Invalid API key');
  assert.equal(extractErrorMessage({ error: 'Nope' }, 'x'), 'Nope');
  assert.equal(extractErrorMessage('plain', 'x'), 'plain');
  assert.equal(extractErrorMessage(null, 'fallback'), 'fallback');
  const models = parseModelsResponse({ data: [{ id: 'a', name: 'Agent A' }, { id: 'b' }, { name: 'no id' }] });
  assert.deepEqual(models, [
    { id: 'a', name: 'Agent A', description: '' },
    { id: 'b', name: 'b', description: '' },
  ]);
  assert.deepEqual(parseModelsResponse(null), []);
});

test('quick prompts have unique ids', () => {
  const ids = QUICK_PROMPTS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});
