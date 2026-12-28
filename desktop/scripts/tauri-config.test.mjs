import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReleaseConfig, DEFAULT_UPDATER_ENDPOINT } from './tauri-config.mjs';

test('no pubkey means no updater block and no updater artifacts', () => {
  assert.deepEqual(buildReleaseConfig({}), {});
  assert.deepEqual(buildReleaseConfig({ TAURI_UPDATER_PUBKEY: '   ' }), {});
  assert.deepEqual(
    buildReleaseConfig({ TAURI_UPDATER_PUBKEY: 'REPLACE_WITH_TAURI_SIGNER_PUBLIC_KEY' }),
    {},
  );
});

test('a real pubkey enables the updater with the hosted manifest endpoint', () => {
  const config = buildReleaseConfig({ TAURI_UPDATER_PUBKEY: 'dW50cnVzdGVkIGNvbW1lbnQ6' });
  assert.deepEqual(config, {
    plugins: {
      updater: {
        pubkey: 'dW50cnVzdGVkIGNvbW1lbnQ6',
        endpoints: [DEFAULT_UPDATER_ENDPOINT],
      },
    },
    bundle: { createUpdaterArtifacts: true },
  });
});

test('endpoint override must be https', () => {
  assert.throws(
    () =>
      buildReleaseConfig({
        TAURI_UPDATER_PUBKEY: 'dW50cnVzdGVkIGNvbW1lbnQ6',
        TAURI_UPDATER_ENDPOINT: 'http://insecure.example/updates',
      }),
    /https/,
  );
});
