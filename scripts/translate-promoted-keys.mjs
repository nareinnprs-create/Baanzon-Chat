#!/usr/bin/env node
/**
 * Deterministic translation workflow for promoted i18n fallback keys (D12).
 *
 * The locale bundles currently carry English fallback text for promoted keys.
 * This script plans, translates (through the configured Opraiz gateway only),
 * validates and applies translations without touching existing translations.
 *
 * Modes:
 *   plan       Offline. Lists fallback keys per locale (deterministic, no network).
 *   translate  Calls ${OPRAIZ_BASEURL}/chat/completions with temperature 0 for
 *              every fallback key and writes resumable JSON to --out.
 *              Requires OPRAIZ_BASEURL and OPRAIZ_API_KEY; fails fast otherwise.
 *   apply      Offline. Merges a translate result into locale bundles, replacing
 *              only missing/empty/English-fallback values. Existing translated
 *              values are never overwritten.
 *   --check    Offline parity/plan check for the keys file.
 *
 * Usage:
 *   node scripts/translate-promoted-keys.mjs plan [--json] [--locales de,fr]
 *   node scripts/translate-promoted-keys.mjs translate --out <file> [--locales de,fr]
 *   node scripts/translate-promoted-keys.mjs apply --fill <file> [--locales de,fr] [--dry-run]
 *   node scripts/translate-promoted-keys.mjs --check
 *
 * Human review of machine translations remains external and required before
 * shipping non-English strings.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_KEYS_FILE = path.join(REPO_ROOT, 'scripts', 'i18n-promoted-keys.json');
const DEFAULT_MODEL = process.env.I18N_MODEL || '@cf/zai-org/glm-5.3';

const LANG_NAMES = {
  ar: 'Arabic',
  as: 'Assamese (Bengali script)',
  bn: 'Bengali',
  bo: 'Tibetan',
  bs: 'Bosnian',
  ca: 'Catalan',
  cs: 'Czech',
  da: 'Danish',
  de: 'German',
  es: 'Spanish',
  et: 'Estonian',
  fa: 'Persian',
  fi: 'Finnish',
  fr: 'French',
  gu: 'Gujarati',
  he: 'Hebrew',
  hi: 'Hindi',
  hu: 'Hungarian',
  hy: 'Armenian',
  id: 'Indonesian',
  is: 'Icelandic',
  it: 'Italian',
  ja: 'Japanese',
  ka: 'Georgian',
  kn: 'Kannada',
  ko: 'Korean',
  ks: 'Kashmiri (Perso-Arabic script)',
  lt: 'Lithuanian',
  lv: 'Latvian',
  mai: 'Maithili (Devanagari script)',
  ml: 'Malayalam',
  mr: 'Marathi',
  nb: 'Norwegian Bokmal',
  ne: 'Nepali',
  nl: 'Dutch',
  nn: 'Norwegian Nynorsk',
  or: 'Odia (Odia script)',
  pa: 'Punjabi',
  pl: 'Polish',
  'pt-BR': 'Brazilian Portuguese',
  'pt-PT': 'European Portuguese',
  ru: 'Russian',
  sat: 'Santali (Ol Chiki script)',
  si: 'Sinhala',
  sk: 'Slovak',
  sl: 'Slovenian',
  sv: 'Swedish',
  ta: 'Tamil',
  te: 'Telugu',
  th: 'Thai',
  tr: 'Turkish',
  ug: 'Uyghur',
  uk: 'Ukrainian',
  ur: 'Urdu',
  vi: 'Vietnamese',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
};

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJsonPreservingEol(file, value) {
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const text = JSON.stringify(value, null, 2).replace(/\n/g, eol) + eol;
  fs.writeFileSync(file, text, 'utf8');
}

function localesRoot(root) {
  return path.join(root, 'client', 'src', 'locales');
}

export function listLocaleDirs(root) {
  const dir = localesRoot(root);
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir)
    .filter((entry) => entry !== 'en' && fs.existsSync(path.join(dir, entry, 'translation.json')))
    .sort();
}

export function loadLocaleBundles(root, only) {
  const dir = localesRoot(root);
  const filter = only && only.length > 0 ? new Set(only) : null;
  const bundles = {};
  for (const locale of listLocaleDirs(root)) {
    if (filter && !filter.has(locale)) {
      continue;
    }
    bundles[locale] = readJson(path.join(dir, locale, 'translation.json'));
  }
  return bundles;
}

export function loadPromotedKeys(keysFile = DEFAULT_KEYS_FILE) {
  const parsed = readJson(keysFile);
  const list = Array.isArray(parsed) ? parsed : Object.keys(parsed);
  return [...new Set(list.filter((key) => typeof key === 'string' && key.trim()))].sort();
}

export function isFallbackValue(bundle, key, english) {
  if (!(key in bundle)) {
    return true;
  }
  const value = bundle[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return true;
  }
  return typeof english === 'string' && value === english;
}

/** Deterministic fallback key selection: input key order is preserved after sorting. */
export function selectFallbackKeys({ en, bundle, keys }) {
  return [...keys]
    .filter((key) => typeof en[key] === 'string' && en[key].trim() !== '')
    .filter((key) => isFallbackValue(bundle, key, en[key]))
    .sort();
}

export function buildWorkPlan({ en, bundles, keys }) {
  const plan = {};
  for (const locale of Object.keys(bundles).sort()) {
    plan[locale] = selectFallbackKeys({ en, bundle: bundles[locale], keys });
  }
  return plan;
}

export function placeholdersOf(text) {
  if (typeof text !== 'string') {
    return [];
  }
  return (text.match(/\{\{[^}]+\}\}|%[sd]/g) || []).slice().sort();
}

export function validateTranslation(source, translated) {
  if (typeof translated !== 'string' || translated.trim() === '') {
    return { ok: false, reason: 'empty translation' };
  }
  const sourcePlaceholders = placeholdersOf(source);
  const targetPlaceholders = placeholdersOf(translated);
  if (
    sourcePlaceholders.length !== targetPlaceholders.length ||
    sourcePlaceholders.some((token, index) => token !== targetPlaceholders[index])
  ) {
    return {
      ok: false,
      reason: `placeholder mismatch (expected ${sourcePlaceholders.join(', ') || 'none'})`,
    };
  }
  return { ok: true };
}

export function buildTranslationPrompt({ targetCode, targetName, entries }) {
  const sorted = [...entries].sort((a, b) => a.key.localeCompare(b.key));
  const srcMap = Object.fromEntries(sorted.map((entry) => [entry.key, entry.value]));
  return [
    `Translate a software UI string map into ${targetName} (${targetCode}).`,
    'Input is a JSON object: keys are stable identifiers, values are English UI strings.',
    'Rules:',
    '- Keep every {{placeholder}} and %s/%d token exactly as-is.',
    '- Use concise, natural UI wording (buttons, labels, short sentences).',
    '- Keep consistent tone; do not translate the stable identifiers.',
    '- If a string is an abbreviation or model name, keep it as-is.',
    '- Return every input key exactly once.',
    'Output ONLY a JSON object with the same keys and the translated values.',
    '',
    JSON.stringify(srcMap),
  ].join('\n');
}

export function parseTranslationResponse(content, entries) {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('gateway response did not contain a JSON object');
  }
  let parsed;
  try {
    parsed = JSON.parse(content.slice(start, end + 1));
  } catch {
    throw new Error('gateway response JSON could not be parsed');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('gateway response must be a JSON object');
  }
  const out = {};
  for (const entry of [...entries].sort((a, b) => a.key.localeCompare(b.key))) {
    const translated = parsed[entry.key];
    const check = validateTranslation(entry.value, translated);
    if (!check.ok) {
      throw new Error(`invalid translation for ${entry.key}: ${check.reason}`);
    }
    out[entry.key] = translated.trim();
  }
  return out;
}

export async function translateBatch({
  baseUrl,
  apiKey,
  model = DEFAULT_MODEL,
  targetCode,
  targetName,
  entries,
  fetchImpl = fetch,
  timeoutMs = 120000,
}) {
  if (!baseUrl || !apiKey) {
    throw new Error('NOT_CONFIGURED: set OPRAIZ_BASEURL and OPRAIZ_API_KEY to translate keys.');
  }
  const sorted = [...entries].sort((a, b) => a.key.localeCompare(b.key));
  const prompt = buildTranslationPrompt({ targetCode, targetName, entries: sorted });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 4096,
        messages: [
          {
            role: 'system',
            content: 'You are a precise localization engine. Reply with JSON only.',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const body = typeof response.text === 'function' ? await response.text() : '';
    throw new Error(`gateway ${response.status}: ${String(body).slice(0, 200)}`);
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content ?? '';
  return parseTranslationResponse(content, sorted);
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function normalizeOut(existing) {
  if (
    existing &&
    typeof existing === 'object' &&
    existing.locales &&
    typeof existing.locales === 'object'
  ) {
    return existing;
  }
  return { locales: existing && typeof existing === 'object' ? existing : {} };
}

export async function runTranslation({
  root = REPO_ROOT,
  keysFile = DEFAULT_KEYS_FILE,
  outFile,
  onlyLocales = [],
  model = DEFAULT_MODEL,
  env = process.env,
  fetchImpl = fetch,
  log = () => {},
  apply = false,
  batchSize,
}) {
  const baseUrl = env.OPRAIZ_BASEURL || '';
  const apiKey = env.OPRAIZ_API_KEY || '';
  if (!baseUrl || !apiKey) {
    throw new Error('NOT_CONFIGURED: set OPRAIZ_BASEURL and OPRAIZ_API_KEY to translate keys.');
  }
  if (!outFile) {
    throw new Error('--out <file> is required for translate');
  }
  const en = readJson(path.join(localesRoot(root), 'en', 'translation.json'));
  const keys = loadPromotedKeys(keysFile);
  const bundles = loadLocaleBundles(root, onlyLocales);
  const plan = buildWorkPlan({ en, bundles, keys });
  const size = Math.max(10, Number(batchSize || env.I18N_BATCH || 60));
  const existing = fs.existsSync(outFile) ? normalizeOut(readJson(outFile)) : { locales: {} };
  const result = { model, locales: { ...existing.locales } };
  const persist = () => fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

  let translatedCount = 0;
  let skippedCount = 0;
  for (const locale of Object.keys(plan).sort()) {
    const pendingKeys = plan[locale].filter((key) => {
      const done = result.locales[locale]?.[key];
      return !(typeof done === 'string' && done.trim() !== '');
    });
    skippedCount += plan[locale].length - pendingKeys.length;
    if (pendingKeys.length === 0) {
      log(`[i18n] ${locale}: already complete (${plan[locale].length} fallback keys)`);
      continue;
    }
    const entries = pendingKeys.map((key) => ({ key, value: en[key] }));
    const targetName = LANG_NAMES[locale] || locale;
    log(`[i18n] ${locale}: translating ${entries.length} keys`);
    for (const part of chunk(entries, size)) {
      const piece = await translateBatch({
        baseUrl,
        apiKey,
        model,
        targetCode: locale,
        targetName,
        entries: part,
        fetchImpl,
      });
      result.locales[locale] = { ...(result.locales[locale] || {}), ...piece };
      translatedCount += Object.keys(piece).length;
      persist();
    }
  }
  persist();
  let applied = null;
  if (apply) {
    applied = applyTranslations({ root, fill: result, onlyLocales, dryRun: false });
  }
  return { model, locales: result.locales, translatedCount, skippedCount, applied };
}

export function applyTranslations({ root = REPO_ROOT, fill, onlyLocales = [], dryRun = false }) {
  const en = readJson(path.join(localesRoot(root), 'en', 'translation.json'));
  const maps = fill && fill.locales && typeof fill.locales === 'object' ? fill.locales : fill || {};
  const filter = onlyLocales && onlyLocales.length > 0 ? new Set(onlyLocales) : null;
  const summary = [];
  let totalApplied = 0;
  for (const locale of Object.keys(maps).sort()) {
    if (filter && !filter.has(locale)) {
      continue;
    }
    const localePath = path.join(localesRoot(root), locale, 'translation.json');
    if (!fs.existsSync(localePath)) {
      summary.push({ locale, applied: 0, skipped: 0, missingFile: true });
      continue;
    }
    const bundle = readJson(localePath);
    const map = maps[locale] || {};
    let applied = 0;
    let skipped = 0;
    for (const key of Object.keys(map).sort()) {
      const value = map[key];
      if (typeof value !== 'string' || value.trim() === '' || typeof en[key] !== 'string') {
        skipped += 1;
        continue;
      }
      if (!isFallbackValue(bundle, key, en[key])) {
        skipped += 1;
        continue;
      }
      if (!validateTranslation(en[key], value).ok) {
        skipped += 1;
        continue;
      }
      bundle[key] = value;
      applied += 1;
    }
    if (applied > 0 && !dryRun) {
      writeJsonPreservingEol(localePath, bundle);
    }
    totalApplied += applied;
    summary.push({ locale, applied, skipped });
  }
  return { dryRun, totalApplied, locales: summary };
}

function parseArgs(argv) {
  const args = {
    mode: '',
    root: REPO_ROOT,
    keys: DEFAULT_KEYS_FILE,
    locales: [],
    json: false,
    check: false,
    dryRun: false,
    apply: false,
  };
  const list = argv.slice();
  if (list[0] && !list[0].startsWith('--')) {
    args.mode = list.shift();
  }
  while (list.length) {
    const flag = list.shift();
    if (flag === '--json') args.json = true;
    else if (flag === '--check') args.check = true;
    else if (flag === '--dry-run') args.dryRun = true;
    else if (flag === '--apply') args.apply = true;
    else if (flag === '--root') args.root = path.resolve(list.shift() || REPO_ROOT);
    else if (flag === '--keys') args.keys = path.resolve(list.shift() || DEFAULT_KEYS_FILE);
    else if (flag === '--out') args.out = path.resolve(list.shift() || '');
    else if (flag === '--fill') args.fill = path.resolve(list.shift() || '');
    else if (flag === '--model') args.model = list.shift();
    else if (flag === '--locales')
      args.locales = String(list.shift() || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    else throw new Error(`Unknown argument: ${flag}`);
  }
  return args;
}

function planOutput(args) {
  const en = readJson(path.join(localesRoot(args.root), 'en', 'translation.json'));
  const keys = loadPromotedKeys(args.keys);
  const missingFromEn = keys.filter((key) => typeof en[key] !== 'string');
  const bundles = loadLocaleBundles(args.root, args.locales);
  const plan = buildWorkPlan({ en, bundles, keys });
  const counts = {};
  for (const locale of Object.keys(plan)) {
    counts[locale] = plan[locale].length;
  }
  return { keyCount: keys.length, missingFromEn, locales: counts, plan };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    if (args.check) {
      const output = planOutput(args);
      if (output.missingFromEn.length > 0) {
        console.error(
          `translate-promoted-keys check failed: ${output.missingFromEn.length} keys missing from en`,
        );
        for (const key of output.missingFromEn.slice(0, 10)) console.error(`  ${key}`);
        process.exit(1);
      }
      const locales = Object.keys(output.locales).length;
      const fallbackTotal = Object.values(output.locales).reduce((sum, count) => sum + count, 0);
      console.log(
        `translate-promoted-keys check passed: ${output.keyCount} keys in en, ${locales} locales, ${fallbackTotal} fallback values pending translation.`,
      );
      return;
    }
    if (args.mode === 'plan') {
      const output = planOutput(args);
      if (args.json) {
        console.log(JSON.stringify(output, null, 2));
        return;
      }
      const fallbackTotal = Object.values(output.locales).reduce((sum, count) => sum + count, 0);
      console.log(`Promoted keys: ${output.keyCount}; fallback values pending: ${fallbackTotal}`);
      for (const locale of Object.keys(output.locales)) {
        console.log(`  ${locale}: ${output.locales[locale]} fallback keys`);
      }
      if (output.missingFromEn.length > 0) {
        console.log(`  missing from en: ${output.missingFromEn.length}`);
      }
      return;
    }
    if (args.mode === 'translate') {
      runTranslation({
        root: args.root,
        keysFile: args.keys,
        outFile: args.out,
        onlyLocales: args.locales,
        model: args.model || DEFAULT_MODEL,
        env: process.env,
        log: (line) => console.log(line),
        apply: args.apply,
      })
        .then((result) => {
          console.log(
            `translate-promoted-keys done: translated=${result.translatedCount} skipped=${result.skippedCount} -> ${args.out}`,
          );
        })
        .catch((error) => {
          console.error(error.message || String(error));
          process.exit(1);
        });
      return;
    }
    if (args.mode === 'apply') {
      if (!args.fill) throw new Error('--fill <file> is required for apply');
      const fill = readJson(args.fill);
      const result = applyTranslations({
        root: args.root,
        fill,
        onlyLocales: args.locales,
        dryRun: args.dryRun,
      });
      console.log(
        `translate-promoted-keys apply${result.dryRun ? ' (dry-run)' : ''}: ${result.totalApplied} values updated`,
      );
      for (const entry of result.locales) {
        console.log(`  ${entry.locale}: applied=${entry.applied} skipped=${entry.skipped}`);
      }
      return;
    }
    throw new Error('Usage: plan | translate --out <file> | apply --fill <file> | --check');
  } catch (error) {
    console.error(error.message || String(error));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
