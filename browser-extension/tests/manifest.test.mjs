import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

test('manifest is a valid MV3 extension', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Baanzon Chat');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.equal(manifest.side_panel.default_path, 'sidepanel/sidepanel.html');
  assert.equal(manifest.options_ui.page, 'options/options.html');
});

test('extension pages enforce a restrictive CSP', () => {
  assert.equal(
    manifest.content_security_policy?.extension_pages,
    "script-src 'self'; object-src 'none'",
  );
});

test('manifest uses minimal permissions', () => {
  assert.deepEqual([...manifest.permissions].sort(), [
    'activeTab',
    'contextMenus',
    'scripting',
    'sidePanel',
    'storage',
  ]);
  assert.ok(!manifest.permissions.includes('<all_urls>'));
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.ok(!manifest.permissions.includes('webRequest'));
  assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*']);
});

test('all files referenced by the manifest exist', () => {
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.side_panel.default_path,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((script) => [...script.js, ...(script.css || [])]),
  ];
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `missing ${file}`);
  }
  const html = [
    manifest.action.default_popup,
    manifest.side_panel.default_path,
    manifest.options_ui.page,
  ];
  for (const page of html) {
    const source = fs.readFileSync(path.join(ROOT, page), 'utf8');
    for (const match of source.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = path.resolve(path.dirname(path.join(ROOT, page)), match[1]);
      assert.ok(fs.existsSync(target), `${page} references missing ${match[1]}`);
    }
  }
});

test('icons are valid PNGs with the declared sizes', () => {
  for (const [size, file] of Object.entries(manifest.icons)) {
    const buffer = fs.readFileSync(path.join(ROOT, file));
    assert.equal(buffer.subarray(1, 4).toString('ascii'), 'PNG', `${file} is not a PNG`);
    assert.equal(buffer.readUInt32BE(16), Number(size), `${file} width`);
    assert.equal(buffer.readUInt32BE(20), Number(size), `${file} height`);
  }
});

test('content script matches web pages and runs at document_idle', () => {
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['http://*/*', 'https://*/*']);
  assert.deepEqual(manifest.content_scripts[0].js, ['content/content.js']);
  assert.equal(manifest.content_scripts[0].run_at, 'document_idle');
});
