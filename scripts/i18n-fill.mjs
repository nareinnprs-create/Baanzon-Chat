#!/usr/bin/env node
/**
 * Fills missing translations for the Surpass promoted keys (batch 7).
 *
 * Modes:
 *   translate  Run on the pod (gateway creds live in /workspace/baanzon/.env).
 *              For every locale missing the promoted keys, asks the Opraiz
 *              gateway for a JSON translation map and writes one result file.
 *   apply      Run locally. Merges a translate result file into the repo's
 *              client/src/locales/<dir>/translation.json, preserving key order
 *              and appending missing keys at the end.
 *
 * Usage:
 *   node scripts/i18n-fill.mjs translate --locales <dir> --keys <file> --out <file>
 *   node scripts/i18n-fill.mjs apply --locales <dir> --fill <file> [--locales-only de,fr]
 *
 * Env (translate): OPRAIZ_BASEURL, OPRAIZ_API_KEY, optional I18N_MODEL
 * (default @cf/zai-org/glm-5.3).
 */
import fs from 'node:fs';
import path from 'node:path';

const MODEL = process.env.I18N_MODEL || '@cf/zai-org/glm-5.3';
/** Keys per request. Smaller batches survive gateway timeouts and truncated JSON. */
const BATCH = Math.max(10, Number(process.env.I18N_BATCH || 60));
const FALLBACK_MODEL =
  process.env.I18N_FALLBACK_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const GATEWAY = (process.env.OPRAIZ_BASEURL || '').replace(/\/+$/, '');
const API_KEY = process.env.OPRAIZ_API_KEY || '';
/** Locales translated in parallel. Keep low enough to avoid gateway rate limits. */
const CONCURRENCY = Math.max(1, Number(process.env.I18N_CONCURRENCY || 4));
/** Abort a stuck gateway request instead of hanging the whole workflow. */
const REQUEST_TIMEOUT_MS = Math.max(5000, Number(process.env.I18N_TIMEOUT_MS || 120000));

const LANG_NAMES = {
  ar: 'Arabic',
  as: 'Assamese (Bengali script)',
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
  bn: 'Bengali',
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
  nb: 'Norwegian Bokmål',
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

function parseArgs(argv) {
  const args = {};
  const list = argv.slice();
  args.mode = list.shift();
  while (list.length) {
    const flag = list.shift();
    if (flag.startsWith('--')) args[flag.slice(2)] = list.shift();
  }
  return args;
}

function localeDirs(localesRoot) {
  return fs
    .readdirSync(localesRoot)
    .filter((d) => fs.statSync(path.join(localesRoot, d)).isDirectory() && d !== 'en')
    .sort();
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function translateBatch(source, targetName, targetCode, pairs, model = MODEL) {
  const keyText = pairs.map((k) => k.key);
  const srcMap = Object.fromEntries(pairs.map((k) => [k.key, k.value]));
  const prompt = [
    `Translate a software UI string map into ${targetName} (${targetCode}).`,
    'Input is a JSON object: keys are stable identifiers, values are English UI strings.',
    'Rules:',
    '- Keep every {{placeholder}} and %s/%d token exactly as-is.',
    '- Use concise, natural UI wording (buttons, labels, short sentences).',
    '- Keep consistent tone; do not translate the stable identifiers.',
    '- If a string is an abbreviation or model name, keep it as-is.',
    'Output ONLY a JSON object with the same keys and the translated values.',
    '',
    JSON.stringify(srcMap),
  ].join('\n');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${GATEWAY}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        // Indic scripts cost ~3x the tokens of English; without this the reply
        // is cut mid-JSON and the whole batch is lost.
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
    clearTimeout(timeout);
  }
  if (!res.ok) {
    throw new Error(`gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content ?? '';
  const jsonText = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1);
  const parsed = JSON.parse(jsonText);
  const missing = keyText.filter((k) => typeof parsed[k] !== 'string' || !parsed[k].trim());
  if (missing.length) {
    throw new Error(`model returned no value for ${missing.length}/${keyText.length} keys`);
  }
  return parsed;
}

/**
 * One chunk with its own retries. A single empty or truncated reply must not
 * abort a whole locale: low-resource scripts (Odia, Santali, Kashmiri) fail
 * intermittently, and every chunk already written is kept on disk.
 */
async function translateChunk(en, targetName, targetCode, part, model = MODEL) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await translateBatch(en, targetName, targetCode, part, model);
    } catch (err) {
      lastError = err;
      /** A chunk that keeps failing is usually one pathological string:
       *  halve it so the rest of the locale is not blocked. */
      if (part.length > 1) {
        const mid = Math.ceil(part.length / 2);
        const left = await translateChunk(en, targetName, targetCode, part.slice(0, mid), model);
        const right = await translateChunk(en, targetName, targetCode, part.slice(mid), model);
        return { ...left, ...right };
      }
      /**
       * A single key that will not translate must not abort the locale: after
       * the retries, leave it missing (the UI falls back to English).
       */
      if (process.env.I18N_SKIP_FAILED === '1' && attempt === 3) {
        console.log(`[i18n] ${targetCode}: skipped ${part[0].key}: ${lastError?.message || err}`);
        return {};
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  throw lastError;
}

async function modeTranslate(args) {
  const localesRoot = args.locales;
  const keys = JSON.parse(fs.readFileSync(args.keys, 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(localesRoot, 'en', 'translation.json'), 'utf8'));
  const pairs = keys.filter((k) => typeof en[k] === 'string');
  if (pairs.length !== keys.length) {
    console.log(`[i18n] WARNING: ${keys.length - pairs.length} promoted keys absent from en`);
  }
  /** Resume: chunks already written by a previous run are kept, so a long
   *  full-locale translation survives a failed chunk or a restarted process. */
  const result = fs.existsSync(args.out) ? JSON.parse(fs.readFileSync(args.out, 'utf8')) : {};
  const persist = () => fs.writeFileSync(args.out, JSON.stringify(result));
  let okLocales = 0;
  let failLocales = 0;
  async function translateLocale(dir) {
    const locPath = path.join(localesRoot, dir, 'translation.json');
    if (!fs.existsSync(locPath)) {
      console.log(`[i18n] ${dir}: no translation.json, skipped`);
      return;
    }
    const loc = JSON.parse(fs.readFileSync(locPath, 'utf8'));
    const done_ = result[dir] ?? {};
    const missing = pairs.filter(
      (k) => (!(k in loc) || !String(loc[k]).trim()) && !String(done_[k] ?? '').trim(),
    );
    if (missing.length === 0) {
      console.log(`[i18n] ${dir}: already complete`);
      return;
    }
    console.log(`[i18n] ${dir}: start (${missing.length} keys)`);
    result[dir] = { ...done_ };
    let done = false;
    for (let attempt = 1; attempt <= 2 && !done; attempt += 1) {
      try {
        for (const part of chunk(missing, BATCH)) {
          const piece = await translateChunk(
            en,
            LANG_NAMES[dir] || dir,
            dir,
            part.map((key) => ({ key, value: en[key] })),
          );
          result[dir] = { ...result[dir], ...piece };
          persist();
        }
        done = true;
      } catch (err) {
        console.log(
          `[i18n] ${dir}: attempt ${attempt} failed: ${String(err.message || err).slice(0, 160)}`,
        );
      }
    }
    if (!done) {
      /** One last shot on the fallback model - persistent 408s on the primary
       * (e.g. Tibetan on glm-5.3) usually clear on the smaller model. */
      const remaining = missing.filter((k) => !String(result[dir][k] ?? '').trim());
      try {
        for (const part of chunk(remaining, BATCH)) {
          const piece = await translateChunk(
            en,
            LANG_NAMES[dir] || dir,
            dir,
            part.map((key) => ({ key, value: en[key] })),
            FALLBACK_MODEL,
          );
          result[dir] = { ...result[dir], ...piece };
          persist();
        }
        done = true;
        console.log(`[i18n] ${dir}: filled on fallback model`);
      } catch (err) {
        console.log(`[i18n] ${dir}: fallback failed: ${String(err.message || err).slice(0, 160)}`);
      }
    }
    if (done) {
      okLocales += 1;
      console.log(`[i18n] ${dir}: filled ${missing.length}`);
    } else {
      failLocales += 1;
    }
    persist();
  }

  const dirs = localeDirs(localesRoot);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < dirs.length) {
      const dir = dirs[nextIndex++];
      await translateLocale(dir);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, dirs.length) }, () => worker()));
  persist();
  console.log(
    `[i18n] done: locales=${okLocales} failed=${failLocales} keys=${pairs.length} -> ${args.out}`,
  );
}

function modeApply(args) {
  const fill = JSON.parse(fs.readFileSync(args.fill, 'utf8'));
  const only = args['locales-only'] ? new Set(args['locales-only'].split(',')) : null;
  let totalKeys = 0;
  for (const [dir, map] of Object.entries(fill)) {
    if (only && !only.has(dir)) continue;
    const locPath = path.join(args.locales, dir, 'translation.json');
    if (!fs.existsSync(locPath)) {
      console.log(`[apply] ${dir}: no file, skipped`);
      continue;
    }
    const raw = fs.readFileSync(locPath, 'utf8');
    const loc = JSON.parse(raw);
    let added = 0;
    for (const [key, value] of Object.entries(map)) {
      if (typeof value === 'string' && value.trim() && !(key in loc)) {
        loc[key] = value;
        added += 1;
      }
    }
    fs.writeFileSync(locPath, JSON.stringify(loc, null, 2) + '\n');
    totalKeys += added;
    console.log(`[apply] ${dir}: +${added}`);
  }
  console.log(`[apply] total added: ${totalKeys}`);
}

const args = parseArgs(process.argv.slice(2));
if (args.mode === 'translate') {
  if (!GATEWAY || !API_KEY) {
    console.error('[i18n] OPRAIZ_BASEURL / OPRAIZ_API_KEY required');
    process.exit(1);
  }
  await modeTranslate(args);
} else if (args.mode === 'apply') {
  modeApply(args);
} else {
  console.error('usage: i18n-fill.mjs <translate|apply> --locales <dir> ...');
  process.exit(1);
}
