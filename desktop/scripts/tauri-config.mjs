import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_UPDATER_ENDPOINT =
  'https://baanzonchat.opraiz.com/desktop/updates/{{target}}/{{arch}}/{{current_version}}';

/**
 * Builds the Tauri `--config` override. Without `TAURI_UPDATER_PUBKEY` the
 * override is empty, so the base config (empty updater pubkey/endpoints, no
 * updater artifacts) produces an unsigned build whose update checks say "not
 * configured" instead of shipping a placeholder key.
 */
export function buildReleaseConfig(env = process.env) {
  const pubkey = (env.TAURI_UPDATER_PUBKEY || '').trim();
  const endpoint = (env.TAURI_UPDATER_ENDPOINT || DEFAULT_UPDATER_ENDPOINT).trim();
  if (!pubkey || pubkey.startsWith('REPLACE_WITH')) {
    return {};
  }
  if (!/^https:\/\//.test(endpoint)) {
    throw new Error('TAURI_UPDATER_ENDPOINT must be an https URL');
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
    if (!process.env.TAURI_SIGNING_PRIVATE_KEY) {
      console.warn(
        '[tauri-config] TAURI_SIGNING_PRIVATE_KEY is not set; tauri build will fail until the signer key is provided',
      );
    }
  } else {
    console.log('[tauri-config] TAURI_UPDATER_PUBKEY not set; building without updater artifacts');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
