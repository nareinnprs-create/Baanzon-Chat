#!/usr/bin/env node
/**
 * Promotes missing `com_ui_*` keys into `client/src/locales/en/translation.json`
 * and propagates every `en` key to all locale bundles using the English string
 * as fallback.
 *
 * Sources for English fallback values, in order of preference:
 *   1. PROMOTED_KEYS below (audited copy with exact expected values)
 *   2. feature-local `i18n.json` files under `client/src/components/**`
 *   3. inline fallbacks (`localizeOrFallback(..., 'key', 'Fallback')`,
 *      `copy('key', 'Fallback')`, `l('key', 'Fallback')`, `tr('key', 'Fallback')`)
 *   4. a humanized form of the key suffix for anything still missing
 *
 * Default mode appends any key present in `en` but missing from another locale
 * using the English string as fallback. Existing translations and key order are
 * never touched; new keys are appended in `en` order.
 * `--check` verifies key parity across all locales and that every literal
 * `com_ui_*` key referenced anywhere in `client/src` (non-test source) or in a
 * feature `i18n.json` exists in `en`.
 *
 * Usage:
 *   node scripts/promote-missing-i18n-keys.mjs [--check] [--root <repo-root>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Audited keys with exact English copy. */
export const PROMOTED_KEYS = {
  com_ui_marketplace_agent_id_label: 'Agent ID',
  com_ui_marketplace_publish_agent: 'Publish agent',
  com_ui_marketplace_publish_agent_failed: 'Publish agent failed',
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
  com_ui_offline_cache_age_just_now: 'just now',
  com_ui_offline_cache_age_minutes: '{{count}}m ago',
  com_ui_offline_cache_age_hours: '{{count}}h ago',
  com_ui_offline_cache_age_days: '{{count}}d ago',
  com_ui_offline_route_description: 'Offline & low-data',
  com_ui_offline_scan_hint: 'Scan a document to extract text',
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

const KEY_PATTERN = /com_ui_[a-z0-9_]+/g;
const SOURCE_EXT = /\.(tsx?|jsx?)$/;
const TEST_FILE = /(__tests__|\.(test|spec)\.(tsx?|jsx?)$)/;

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
    if (entry.name === 'node_modules') return [];
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function sourceFiles(root) {
  const srcRoot = path.join(root, 'client/src');
  return walk(srcRoot).filter((file) => {
    const rel = file.slice(srcRoot.length + 1).replace(/\\/g, '/');
    if (rel.startsWith('locales/')) return false;
    if (!SOURCE_EXT.test(file)) return false;
    return !TEST_FILE.test(file);
  });
}

function featureI18nFiles(root) {
  const srcRoot = path.join(root, 'client/src');
  return walk(srcRoot).filter((file) => file.endsWith(`${path.sep}i18n.json`));
}

/** English fallbacks declared inline in source, e.g. copy('key', 'Fallback'). */
function collectInlineFallbacks(root) {
  const hints = new Map();
  const pattern =
    /(?:localizeOrFallback|copy|l|tr)\(\s*(?:localize\s*,\s*)?['"`](com_ui_[a-z0-9_]+)['"`]\s*,\s*['"`]([^'"`\n]+)['"`]/g;
  for (const file of sourceFiles(root)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(pattern)) {
      const [, key, fallback] = match;
      if (!hints.has(key) && fallback && !fallback.includes('${')) {
        hints.set(key, fallback);
      }
    }
  }
  return hints;
}

/** Values from feature-local i18n.json bundles. */
function collectFeatureBundles(root) {
  const values = new Map();
  for (const file of featureI18nFiles(root)) {
    let bundle;
    try {
      bundle = readJson(file);
    } catch {
      continue;
    }
    for (const [key, value] of Object.entries(bundle)) {
      if (!values.has(key) && typeof value === 'string') {
        values.set(key, value);
      }
    }
  }
  return values;
}

function referencedKeys(root) {
  const keys = new Set();
  for (const file of sourceFiles(root)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/['"`](com_ui_[a-z0-9_]+)['"`]/g)) {
      keys.add(match[1]);
    }
  }
  return keys;
}

const WORD_CASE = {
  '2fa': '2FA',
  api: 'API',
  csv: 'CSV',
  dpa: 'DPA',
  id: 'ID',
  json: 'JSON',
  oauth: 'OAuth',
  oidc: 'OIDC',
  ok: 'OK',
  pdf: 'PDF',
  scim: 'SCIM',
  sla: 'SLA',
  sso: 'SSO',
  stt: 'STT',
  tts: 'TTS',
  ui: 'UI',
  upi: 'UPI',
  url: 'URL',
};

/** Readable English fallback derived from a key suffix when no copy exists. */
function humanizeKey(key) {
  const suffix = key.replace(/^com_ui_/, '');
  const words = suffix.split('_').filter(Boolean);
  const text = words
    .map(
      (word, index) =>
        WORD_CASE[word] ?? (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word),
    )
    .join(' ');
  return text || key;
}

function main() {
  const { check, root } = parseArgs(process.argv.slice(2));
  const dirs = localeDirs(root);
  const localesRoot = path.join(root, 'client/src/locales');
  const enPath = path.join(localesRoot, 'en/translation.json');

  const featureBundles = collectFeatureBundles(root);
  const inlineFallbacks = collectInlineFallbacks(root);
  const referenced = referencedKeys(root);

  if (!check) {
    const en = readJson(enPath);
    const stats = { promoted: 0, bundle: 0, inline: 0, humanized: 0 };
    for (const [key, value] of Object.entries(PROMOTED_KEYS)) {
      if (!(key in en)) {
        en[key] = value;
        stats.promoted += 1;
      }
    }
    for (const [key, value] of featureBundles) {
      if (!(key in en)) {
        en[key] = value;
        stats.bundle += 1;
      }
    }
    for (const key of [...referenced].sort()) {
      if (key in en) continue;
      if (inlineFallbacks.has(key)) {
        en[key] = inlineFallbacks.get(key);
        stats.inline += 1;
      } else {
        en[key] = humanizeKey(key);
        stats.humanized += 1;
      }
    }
    writeJsonPreservingEol(enPath, en);
    console.log(
      `en: +${stats.promoted} audited, +${stats.bundle} feature-bundle, +${stats.inline} inline-fallback, +${stats.humanized} humanized = ${Object.keys(en).length} keys`,
    );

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
    for (const entry of changed.slice(0, 8)) console.log(`  ${entry.dir}: +${entry.added}`);
    if (changed.length > 8) console.log(`  ... ${changed.length - 8} more locales updated`);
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
  for (const key of [...referenced].sort()) {
    if (!(key in en)) problems.push(`referenced key missing from en: ${key}`);
  }
  for (const key of [...featureBundles.keys()].sort()) {
    if (!(key in en)) problems.push(`feature i18n.json key missing from en: ${key}`);
  }

  if (problems.length > 0) {
    console.error(`i18n check failed (${problems.length}):`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(
    `i18n check passed: ${dirs.length} locales x ${enKeys.length} keys, ${Object.keys(PROMOTED_KEYS).length} audited keys present, ${referenced.size} referenced keys and ${featureBundles.size} feature-bundle keys in en.`,
  );
}

main();
