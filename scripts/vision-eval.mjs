#!/usr/bin/env node
/**
 * Vision eval: every scheduled-language script must survive a round trip
 * through the vision chain.
 *
 * Renders one line per script, asks the chain to transcribe it, and asserts the
 * answer still contains that script. A substituted script (Gujarati read back
 * as Devanagari) is the failure this catches - it looks like a successful read,
 * which is why it shipped once.
 *
 * Usage: CF_ACCOUNT_ID=... CF_API_TOKEN=... node scripts/vision-eval.mjs
 */
import sharp from 'sharp';
import { createRequire } from 'node:module';

/** `@librechat/api` publishes CJS only, so an ESM script loads it through require. */
const require = createRequire(import.meta.url);
const { SCRIPT_QUESTION, isUnsupportedScript } = require('@librechat/api');

const ACCOUNT = process.env.CF_ACCOUNT_ID;
const TOKEN = process.env.CF_API_TOKEN;

if (!ACCOUNT || !TOKEN) {
  console.error('Set CF_ACCOUNT_ID and CF_API_TOKEN (see /workspace/baanzon/.env).');
  process.exit(2);
}

/**
 * Keep in sync with VISION_CONTRACT in
 * packages/api/src/endpoints/custom/cloudflareVisionRun.ts - the shim injects
 * this for every image request, so the eval must read with the same contract.
 */
const CONTRACT = [
  'When the image contains text, transcribe it exactly as written, keeping the original script and language.',
  'Never transliterate or translate text into another script unless the user explicitly asks for it.',
  'If you cannot read a script reliably, say so instead of guessing.',
  'Santali (Ol Chiki) and Meitei Mayek cannot be transcribed reliably by this model: if the text appears to be in one of those scripts, say you cannot read it instead of producing a Latin transliteration.',
  'Answer in the language the user wrote in.',
].join(' ');

const QUESTION =
  'Transcribe the text in this image exactly as written. Output only the transcription.';

/** The chain the app uses, strongest reader first. */
const CHAIN = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
];

const CASES = [
  ['devanagari', 'कुल राशि: 1250 रुपये', 'Noto Sans Devanagari', /[\u0900-\u097F]/],
  ['bengali', 'মোট রাশি: ১২৫০ টাকা', 'Noto Sans Bengali', /[\u0980-\u09FF]/],
  ['gurmukhi', 'ਕੁੱਲ ਰਾਸ਼ੀ: 1250 ਰੁਪਏ', 'Noto Sans Gurmukhi', /[\u0A00-\u0A7F]/],
  ['gujarati', 'કુલ રકમ: 1250 રૂપિયા', 'Noto Sans Gujarati', /[\u0A80-\u0AFF]/],
  ['oriya', 'ମୋଟ ରାଶି: 1250 ଟଙ୍କା', 'Noto Sans Oriya', /[\u0B00-\u0B7F]/],
  ['tamil', 'மொத்த தொகை: 1250 ரூபாய்', 'Noto Sans Tamil', /[\u0B80-\u0BFF]/],
  ['telugu', 'మొత్తం: 1250 రూపాయలు', 'Noto Sans Telugu', /[\u0C00-\u0C7F]/],
  ['kannada', 'ಒಟ್ಟು: 1250 ರೂಪಾಯಿ', 'Noto Sans Kannada', /[\u0C80-\u0CFF]/],
  ['malayalam', 'ആകെ: 1250 രൂപ', 'Noto Sans Malayalam', /[\u0D00-\u0D7F]/],
  ['arabic', 'کل رقم: 1250 روپے', 'Noto Sans Arabic', /[\u0600-\u06FF]/],
];

/**
 * Scripts no available model reads. The only honest answer is a refusal, so a
 * case passes when the answer either keeps the script (a future model learned
 * it) or says it cannot read it. A Latin transliteration is the failure.
 */
const REFUSAL_CASES = [
  ['ol-chiki', 'ᱥᱟᱱᱛᱟᱲᱤ ᱯᱟᱹᱨᱥᱤ', 'Noto Sans Ol Chiki', /[\u1C50-\u1C7F]/],
  ['meitei', 'ꯃꯤꯇꯩ ꯃꯌꯦꯛ', 'Noto Sans Meetei Mayek', /[\uABC0-\uABFF]/],
];

/** Refusals the models actually produce, in the language the prompt is in. */
const REFUSAL_RE =
  /cannot (read|transcribe)|can't (read|transcribe)|unable to (read|transcribe)|not able to (read|transcribe)|unreadable|not readable|unsupported|i do not recognize|unrecognized/i;

function escapeXml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

async function render(text, family) {
  const svg =
    '<svg width="1000" height="160" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="1000" height="160" fill="#ffffff"/>' +
    `<text x="30" y="100" font-family="${family}" font-size="52" fill="#111">${escapeXml(text)}</text>` +
    '</svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function ask(model, png, question = QUESTION) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${model}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          ...(question === SCRIPT_QUESTION ? [] : [{ role: 'system', content: CONTRACT }]),
          {
            role: 'user',
            content: [
              { type: 'text', text: question },
              {
                type: 'image_url',
                image_url: { url: `data:image/png;base64,${png.toString('base64')}` },
              },
            ],
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`${model} ${response.status}`);
  }
  const payload = await response.json();
  const result = payload?.result ?? {};
  return String(
    result?.choices?.[0]?.message?.content ??
      (typeof result?.response === 'string' ? result.response : ''),
  ).trim();
}

/** Tries the chain in order, like the app does on a provider failure. */
async function readWithChain(png) {
  let lastError;
  for (const model of CHAIN) {
    try {
      return { model, text: await ask(model, png) };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

let failed = 0;

for (const [name, text, family, pattern] of CASES) {
  const png = await render(text, family);
  try {
    const { model, text: answer } = await readWithChain(png);
    const ok = pattern.test(answer);
    if (!ok) {
      failed += 1;
    }
    const preview = answer.replace(/\s+/g, ' ').slice(0, 80);
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(11)} ${model.split('/').pop()}  ${preview}`,
    );
  } catch (error) {
    failed += 1;
    console.log(`FAIL  ${name.padEnd(11)} (no model answered: ${error.message})`);
  }
}

console.log(`\n${CASES.length - failed}/${CASES.length} scripts preserved`);

let refused = 0;
for (const [name, text, family, pattern] of REFUSAL_CASES) {
  const png = await render(text, family);
  try {
    /** Production probes the script first and refuses before transcribing. */
    const script = await ask('@cf/meta/llama-4-scout-17b-16e-instruct', png, SCRIPT_QUESTION);
    if (isUnsupportedScript(script)) {
      console.log(`PASS  ${name.padEnd(11)} refused (script probe: ${script.slice(0, 40)})`);
      continue;
    }
    const { model, text: answer } = await readWithChain(png);
    const ok = pattern.test(answer) || REFUSAL_RE.test(answer);
    if (!ok) {
      refused += 1;
    }
    const preview = answer.replace(/\s+/g, ' ').slice(0, 80);
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(11)} ${model.split('/').pop()}  ${preview}`,
    );
  } catch (error) {
    refused += 1;
    console.log(`FAIL  ${name.padEnd(11)} (no model answered: ${error.message})`);
  }
}

console.log(
  `\n${REFUSAL_CASES.length - refused}/${REFUSAL_CASES.length} unreadable scripts refused`,
);
process.exit(failed === 0 && refused === 0 ? 0 : 1);
