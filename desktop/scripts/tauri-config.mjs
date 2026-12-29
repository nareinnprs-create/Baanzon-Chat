import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_UPDATER_ENDPOINT =
  'https://baanzonchat.opraiz.com/desktop/updates/{{target}}/{{arch}}/{{current_version}}';

const PLACEHOLDER_PREFIX = 'REPLACE_WITH';
const PUBKEY_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function isTruthy(value) {
  return ['1', 'true', 'yes', 'on', 'enforce'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase(),
  );
}

function isPlaceholder(value) {
  return value.startsWith(PLACEHOLDER_PREFIX);
}

/**
 * Builds the Tauri `--config` override. Without `TAURI_UPDATER_PUBKEY` the
 * override is empty, so the base config (empty updater pubkey/endpoints, no
 * updater artifacts) produces an unsigned build whose update checks say "not
 * configured" instead of shipping a placeholder key. When the updater is
 * enabled the signing key is mandatory (fail closed); `TAURI_REQUIRE_UPDATER=true`
 * additionally refuses to produce an updater-less release build.
 */
export function buildReleaseConfig(env = process.env) {
  const pubkey = (env.TAURI_UPDATER_PUBKEY || '').trim();
  const endpoint = (env.TAURI_UPDATER_ENDPOINT || DEFAULT_UPDATER_ENDPOINT).trim();
  const requireUpdater = isTruthy(env.TAURI_REQUIRE_UPDATER);
  if (!pubkey || isPlaceholder(pubkey)) {
    if (requireUpdater) {
      throw new Error('TAURI_UPDATER_PUBKEY is required when TAURI_REQUIRE_UPDATER is enabled');
    }
    return {};
  }
  if (pubkey.length < 16 || !PUBKEY_PATTERN.test(pubkey)) {
    throw new Error('TAURI_UPDATER_PUBKEY must be a base64 Tauri signer public key');
  }
  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new Error('TAURI_UPDATER_ENDPOINT must be an https URL');
  }
  if (parsedEndpoint.protocol !== 'https:') {
    throw new Error('TAURI_UPDATER_ENDPOINT must be an https URL');
  }
  if (parsedEndpoint.username || parsedEndpoint.password) {
    throw new Error('TAURI_UPDATER_ENDPOINT must not contain credentials');
  }
  const signingKey = (env.TAURI_SIGNING_PRIVATE_KEY || '').trim();
  if (!signingKey || isPlaceholder(signingKey)) {
    throw new Error('TAURI_SIGNING_PRIVATE_KEY is required when TAURI_UPDATER_PUBKEY is set');
  }
  return {
    plugins: {
      updater: {
        pubkey,
        endpoints: [endpoint],
      },
    },
    bundle: {
      createUpdaterArtifacts: true,
    },
  };
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outFile = path.join(here, '..', 'src-tauri', 'tauri.release.conf.json');
  const config = buildReleaseConfig(process.env);
  fs.writeFileSync(outFile, `${JSON.stringify(config, null, 2)}\n`);
  if (config.plugins?.updater) {
    console.log('[tauri-config] updater enabled via TAURI_UPDATER_PUBKEY');
  } else {
    console.log('[tauri-config] TAURI_UPDATER_PUBKEY not set; building without updater artifacts');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
