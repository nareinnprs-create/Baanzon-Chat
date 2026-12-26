#!/usr/bin/env node
/**
 * Promotes ChatFirst/Offline fallback keys into every locale bundle.
 *
 * Default mode appends any key present in client/src/locales/en/translation.json
 * but missing from another locale, using the English string as fallback. Existing
 * translations and key order are never touched; new keys are appended in `en` order.
 * `--check` verifies key parity across all 58 locales and that every literal
 * com_ui_* key referenced by ChatFirst/Offline exists in `en`.
 *
 * Usage:
 *   node scripts/promote-missing-i18n-keys.mjs [--check] [--root <repo-root>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 44 keys from the D12 audit, in the order documented in docs/translation-status.md. */
export const PROMOTED_KEYS = {
  com_ui_chat_activity: 'Chat activity',
  com_ui_chat_activity_desc: 'Recent chat-first slash commands and tool runs for your account.',
  com_ui_chat_activity_empty: 'No activity yet',
  com_ui_chat_activity_empty_desc:
    'Run a slash command or tool from chat and it will show up here.',
  com_ui_duration: 'Duration',
  com_ui_ok: 'OK',
  com_ui_role_onboarding_desc:
    'Get starter prompts and recommended tools for how you work. You can change this anytime.',
  com_ui_role_onboarding_title: 'Choose your role',
  com_ui_slash_commands: 'Slash commands',
  com_ui_status: 'Status',
  com_ui_time: 'Time',
  com_ui_tool: 'Tool',
  com_ui_tools_hub_category_india: 'India & role workspaces',
  com_ui_turn_into_template: 'Save to templates',
  com_ui_view_activity: 'View activity',
  com_ui_clear_cache: 'Clear cached data',
  com_ui_clear_failed: 'Clear failed',
  com_ui_enable_low_data: 'Turn on low-data mode',
  com_ui_install_app: 'Install app',
  com_ui_install_app_body:
    'Install Baanzon for faster launches and offline access to cached notes.',
  com_ui_low_data_mode: 'Low-data mode',
  com_ui_low_data_mode_description:
    'Skips heavy images and autoplay, keeps text first, and suits 2G connections.',
  com_ui_low_data_savedata_note: 'Browser Save-Data is on, so low-data mode stays active.',
  com_ui_offline_banner_body:
    'Cached notes and drafts are available. Messages and actions will sync when you reconnect.',
  com_ui_offline_banner_failed: "Couldn't sync {{count}} saved item(s).",
  com_ui_offline_banner_queued: '{{count}} item(s) saved to send later.',
  com_ui_offline_banner_slow:
    'Slow connection ({{type}}). Low-data mode skips heavy images and autoplay.',
  com_ui_offline_banner_syncing: '{{count}} saved item(s) waiting to sync.',
  com_ui_offline_cache: 'Offline cache',
  com_ui_offline_cache_cleared: 'Cached workspace data cleared.',
  com_ui_offline_cache_empty: 'No cached workspace data yet.',
  com_ui_offline_cache_stale: 'stale',
  com_ui_offline_settings: 'Offline and low-data',
  com_ui_offline_settings_cleared: 'Cleared {{count}} error(s); queued for retry.',
  com_ui_offline_settings_queue:
    '{{total}} saved item(s) waiting ({{actions}} action(s), {{messages}} message(s)); {{failed}} failed.',
  com_ui_offline_settings_sync_failed: 'Sync failed. Will retry later.',
  com_ui_offline_settings_synced: 'Synced {{sent}} item(s), {{remaining}} still queued.',
  com_ui_offline_settings_title: 'Offline & low-data',
  com_ui_online: 'Online',
  com_ui_save_data: 'Save-Data',
  com_ui_scan_document: 'Scan document',
  com_ui_share_target: 'Shared with Baanzon',
  com_ui_share_use_in_chat: 'Use in new chat',
  com_ui_sync_now: 'Sync now',
};

function parseArgs(argv) {
  const args = { check: false, root: REPO_ROOT };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--check') args.check = true;
    else if (argv[i] === '--root') args.root = path.resolve(argv[++i] ?? REPO_ROOT);
  }
  return args;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJsonPreservingEol(file, value) {
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const text = JSON.stringify(value, null, 2).replace(/\n/g, eol) + eol;
  fs.writeFileSync(file, text, 'utf8');
}

function localeDirs(root) {
  const localesRoot = path.join(root, 'client/src/locales');
  return fs
    .readdirSync(localesRoot)
    .filter((entry) => fs.existsSync(path.join(localesRoot, entry, 'translation.json')))
    .sort();
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function referencedKeys(root) {
  const keys = new Set();
  const roots = ['client/src/components/ChatFirst', 'client/src/components/Offline'];
  for (const dir of roots) {
    for (const file of walk(path.join(root, dir))) {
      if (!/\.tsx?$/.test(file) || file.includes('__tests__')) continue;
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/['"](com_ui_[a-z0-9_]+)['"]/g)) {
        keys.add(match[1]);
      }
    }
  }
  return keys;
}

function main() {
  const { check, root } = parseArgs(process.argv.slice(2));
  const dirs = localeDirs(root);
  const localesRoot = path.join(root, 'client/src/locales');
  const enPath = path.join(localesRoot, 'en/translation.json');

  if (!check) {
    const en = readJson(enPath);
    for (const [key, value] of Object.entries(PROMOTED_KEYS)) {
      if (!(key in en)) en[key] = value;
    }
    writeJsonPreservingEol(enPath, en);

    const summary = [];
    for (const dir of dirs) {
      const file = path.join(localesRoot, dir, 'translation.json');
      const bundle = readJson(file);
      let added = 0;
      for (const [key, value] of Object.entries(en)) {
        if (!(key in bundle)) {
          bundle[key] = value;
          added += 1;
        }
      }
      if (added > 0) writeJsonPreservingEol(file, bundle);
      summary.push({ dir, added, total: Object.keys(bundle).length });
    }
    const changed = summary.filter((entry) => entry.added > 0);
    console.log(
      `Promoted keys to ${changed.length}/${dirs.length} locale bundles (${summary[0]?.total ?? 0} keys each).`,
    );
    for (const entry of changed) console.log(`  ${entry.dir}: +${entry.added}`);
  }

  const en = readJson(enPath);
  const enKeys = Object.keys(en);
  const problems = [];
  for (const [key, value] of Object.entries(PROMOTED_KEYS)) {
    if (en[key] !== value) problems.push(`en:${key} expected ${JSON.stringify(value)}`);
  }
  for (const dir of dirs) {
    const bundle = readJson(path.join(localesRoot, dir, 'translation.json'));
    const missing = enKeys.filter((key) => !(key in bundle));
    const extra = Object.keys(bundle).filter((key) => !(key in en));
    if (missing.length > 0)
      problems.push(`${dir}: missing ${missing.length} (${missing.slice(0, 3).join(', ')})`);
    if (extra.length > 0) problems.push(`${dir}: extra ${extra.length}`);
    if (Object.keys(bundle).length !== enKeys.length) {
      problems.push(`${dir}: key count ${Object.keys(bundle).length} != ${enKeys.length}`);
    }
  }
  for (const key of [...referencedKeys(root)].sort()) {
    if (!(key in en)) problems.push(`referenced key missing from en: ${key}`);
  }
  if (problems.length > 0) {
    console.error(`i18n check failed (${problems.length}):`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(
    `i18n check passed: ${dirs.length} locales x ${enKeys.length} keys, ${Object.keys(PROMOTED_KEYS).length} promoted keys present, all referenced keys in en.`,
  );
}

main();
