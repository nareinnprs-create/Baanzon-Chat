import type { EnvLike, LlmCompleter } from './types';
import type { TransformMode } from './language';

const DEFAULT_MODEL = 'gpt-4o-mini';
const TIMEOUT_MS = 12_000;

export function buildTransformPrompt(input: {
  text: string;
  targetLanguage: string;
  mode: TransformMode;
  sourceLanguage: string;
}): string {
  const instruction =
    input.mode === 'transliterate'
      ? `Transliterate the text into the ${input.targetLanguage} script.`
      : input.mode === 'hinglish'
        ? 'Rewrite the text in natural Hinglish (Hindi in Latin script mixed with common English words).'
        : `Translate the text into ${input.targetLanguage}, keeping names, numbers and amounts unchanged.`;
  return [
    `Source language: ${input.sourceLanguage}.`,
    instruction,
    'Return only the transformed text, no explanation or quotes.',
    '',
    input.text,
  ].join('\n');
}

/**
 * Optional OpenAI-compatible Opraiz gateway caller. Returns undefined unless both
 * OPRAIZ_BASEURL and OPRAIZ_API_KEY are set, so callers fall back to the
 * deterministic language map.
 */
export function createOpraizCompleter(
  env: EnvLike,
  fetchImpl?: typeof fetch,
): LlmCompleter | undefined {
  const baseUrl = env.OPRAIZ_BASEURL?.trim();
  const apiKey = env.OPRAIZ_API_KEY?.trim();
  if (!baseUrl || !apiKey) {
    return undefined;
  }
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    return undefined;
  }
  const model = env.INDIA_CORE_MODEL?.trim() || env.OPRAIZ_MODEL?.trim() || DEFAULT_MODEL;
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return {
    async complete(prompt: string): Promise<string> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await doFetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.2,
            max_tokens: 800,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Opraiz gateway returned ${response.status}`);
        }
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content?.trim();
        if (!content) {
          throw new Error('Opraiz gateway returned an empty response');
        }
        return content;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
