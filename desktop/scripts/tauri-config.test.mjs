import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildReleaseConfig, DEFAULT_UPDATER_ENDPOINT } from './tauri-config.mjs';

const PUBKEY = 'dW50cnVzdGVkIGNvbW1lbnQ6';
const SIGNING_KEY = 'local-test-key';

test('no pubkey means no updater block and no updater artifacts', () => {
  assert.deepEqual(buildReleaseConfig({}), {});
  assert.deepEqual(buildReleaseConfig({ TAURI_UPDATER_PUBKEY: '   ' }), {});
  assert.deepEqual(
    buildReleaseConfig({ TAURI_UPDATER_PUBKEY: 'REPLACE_WITH_TAURI_SIGNER_PUBLIC_KEY' }),
    {},
  );
});

test('a real pubkey enables the updater with the hosted manifest endpoint', () => {
  const config = buildReleaseConfig({
    TAURI_UPDATER_PUBKEY: PUBKEY,
    TAURI_SIGNING_PRIVATE_KEY: SIGNING_KEY,
  });
  assert.deepEqual(config, {
    plugins: {
      updater: {
        pubkey: PUBKEY,
        endpoints: [DEFAULT_UPDATER_ENDPOINT],
      },
    },
    bundle: { createUpdaterArtifacts: true },
  });
});

test('updater build fails closed when the signing key is missing or a placeholder', () => {
  assert.throws(
    () => buildReleaseConfig({ TAURI_UPDATER_PUBKEY: PUBKEY }),
    /TAURI_SIGNING_PRIVATE_KEY/,
  );
  assert.throws(
    () =>
      buildReleaseConfig({
        TAURI_UPDATER_PUBKEY: PUBKEY,
        TAURI_SIGNING_PRIVATE_KEY: 'REPLACE_WITH_SIGNING_KEY',
      }),
    /TAURI_SIGNING_PRIVATE_KEY/,
  );
});

test('TAURI_REQUIRE_UPDATER fails closed without a pubkey', () => {
  assert.throws(
    () => buildReleaseConfig({ TAURI_REQUIRE_UPDATER: 'true' }),
    /TAURI_UPDATER_PUBKEY/,
  );
});

test('base Tauri CSP does not allow unsafe-inline scripts', () => {
  const configPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'src-tauri',
    'tauri.conf.json',
  );
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const csp = config.app.security.csp;
  const scriptSrc = csp
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('script-src '));
  assert.ok(scriptSrc, 'script-src directive present');
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'script-src must not allow unsafe-inline');
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test('invalid pubkey and non-https or credentialed endpoints are rejected', () => {
  assert.throws(
    () =>
      buildReleaseConfig({
        TAURI_UPDATER_PUBKEY: 'not a base64 key!!',
        TAURI_SIGNING_PRIVATE_KEY: SIGNING_KEY,
      }),
    /base64/,
  );
  assert.throws(
    () =>
      buildReleaseConfig({
        TAURI_UPDATER_PUBKEY: PUBKEY,
        TAURI_SIGNING_PRIVATE_KEY: SIGNING_KEY,
        TAURI_UPDATER_ENDPOINT: 'http://insecure.example/updates',
      }),
    /https/,
  );
  assert.throws(
    () =>
      buildReleaseConfig({
        TAURI_UPDATER_PUBKEY: PUBKEY,
        TAURI_SIGNING_PRIVATE_KEY: SIGNING_KEY,
        TAURI_UPDATER_ENDPOINT: 'https://user:pass@updates.example/manifest.json',
      }),
    /credentials/,
  );
});
