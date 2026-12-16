/**
 * PDF OCR for documents with no text layer.
 *
 * `parseDocument` extracts the text layer; when a PDF is a scan it renders the
 * pages and hands them here. The reader is the same Cloudflare vision chain the
 * chat uses, strongest first, so a page reads the way an attached photo does -
 * including Indic scripts, which the vision contract keeps in their own script.
 */
const { createPdfOcr, SCRIPT_QUESTION } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');

const VISION_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
];

async function readPage(model, imageBase64, prompt, account, token) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      /** A stalled provider must not hang the upload behind it. */
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
            ],
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`${model} answered ${response.status}`);
  }
  const payload = await response.json();
  const result = payload?.result ?? {};
  const content =
    result?.choices?.[0]?.message?.content ??
    (typeof result?.response === 'string' ? result.response : '');
  return String(content ?? '');
}

/** Tries the vision chain in order; a page that fails on one model gets the next. */
async function recognize(imageBase64, prompt) {
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    throw new Error('OCR is not configured (CF_ACCOUNT_ID / CF_API_TOKEN missing)');
  }
  let lastError;
  for (const model of VISION_MODELS) {
    try {
      return await readPage(model, imageBase64, prompt, account, token);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('OCR failed');
}

/**
 * Names the script of the first page. The transcription models answer a
 * transcription request for an unreadable script with invented text; the
 * strongest reader names the script correctly, which is what turns that into a
 * refusal. A probe failure returns null and the document is read normally.
 */
async function detectScript(imageBase64) {
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    return null;
  }
  try {
    const answer = await readPage(
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      imageBase64,
      SCRIPT_QUESTION,
      account,
      token,
    );
    return answer.trim() === '' ? null : answer.trim();
  } catch (error) {
    logger.warn(`[pdfOcr] script probe failed: ${error.message}`);
    return null;
  }
}

module.exports = createPdfOcr({
  recognize,
  detectScript,
  /** A per-deploy page budget; unset keeps the module default. */
  maxPages: Number(process.env.PDF_OCR_MAX_PAGES) || undefined,
});
