import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SERVER_URL,
  buildApiUrl,
  isAllowedServerUrl,
  isSafeExternalUrl,
  normalizeServerUrl,
  serverLabel,
} from '../lib/config.js';

test('normalizeServerUrl accepts https, bare hosts and trailing slashes', () => {
  assert.equal(normalizeServerUrl(''), DEFAULT_SERVER_URL);
  assert.equal(normalizeServerUrl('  '), DEFAULT_SERVER_URL);
  assert.equal(normalizeServerUrl('baanzonchat.opraiz.com'), 'https://baanzonchat.opraiz.com');
  assert.equal(normalizeServerUrl('https://baanzonchat.opraiz.com/'), 'https://baanzonchat.opraiz.com');
  assert.equal(normalizeServerUrl('https://example.com/base/'), 'https://example.com/base');
});

test('normalizeServerUrl allows http only for loopback hosts', () => {
  assert.equal(normalizeServerUrl('http://localhost:3080/'), 'http://localhost:3080');
  assert.equal(normalizeServerUrl('http://127.0.0.1:3080'), 'http://127.0.0.1:3080');
  assert.equal(normalizeServerUrl('http://[::1]:3080'), 'http://[::1]:3080');
  assert.throws(() => normalizeServerUrl('http://example.com'), /https/);
});

test('normalizeServerUrl rejects unsafe or malformed URLs', () => {
  assert.throws(() => normalizeServerUrl('javascript:alert(1)'), /http/);
  assert.throws(() => normalizeServerUrl('ftp://example.com'), /http/);
  assert.throws(() => normalizeServerUrl('file:///etc/passwd'), /http/);
  assert.throws(() => normalizeServerUrl('https://user:pass@example.com'), /username|password/);
  assert.throws(() => normalizeServerUrl('https://example.com/?x=1'), /query/);
  assert.throws(() => normalizeServerUrl('https://example.com/#frag'), /fragment/);
  assert.throws(() => normalizeServerUrl('https://exa mple.com'), /valid/);
});

test('isAllowedServerUrl only accepts normalized values', () => {
  assert.equal(isAllowedServerUrl('https://baanzonchat.opraiz.com'), true);
  assert.equal(isAllowedServerUrl('https://baanzonchat.opraiz.com/'), false);
  assert.equal(isAllowedServerUrl('http://example.com'), false);
  assert.equal(isAllowedServerUrl('not a url'), false);
});

test('buildApiUrl joins normalized base and path', () => {
  assert.equal(buildApiUrl('https://example.com/', '/api/agents/v1/models'), 'https://example.com/api/agents/v1/models');
  assert.equal(buildApiUrl('http://localhost:3080', '/api/devices'), 'http://localhost:3080/api/devices');
  assert.throws(() => buildApiUrl('https://example.com', 'api/devices'), /start with/);
});

test('isSafeExternalUrl only allows credential-free http(s)', () => {
  assert.equal(isSafeExternalUrl('https://baanzonchat.opraiz.com/c/new'), true);
  assert.equal(isSafeExternalUrl('http://localhost:3080'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('file:///C:/Windows'), false);
  assert.equal(isSafeExternalUrl('https://user:pass@example.com'), false);
  assert.equal(isSafeExternalUrl(''), false);
});

test('serverLabel returns a compact host label', () => {
  assert.equal(serverLabel('https://baanzonchat.opraiz.com/'), 'baanzonchat.opraiz.com');
  assert.equal(serverLabel('http://localhost:3080'), 'localhost:3080');
  assert.equal(serverLabel('bogus://x'), 'baanzonchat.opraiz.com');
});
