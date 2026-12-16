/**
 * Script identification for transcription requests.
 *
 * The transcription contract asks a model to say when it cannot read a script,
 * and the 2026-12-15 probe shows that instruction is not enough: Santali (Ol
 * Chiki) came back as mathematical alphanumerics and Meitei Mayek as invented
 * Devanagari. No available model reads either script, so the only honest
 * outcome is a refusal - and the model will not refuse on its own.
 *
 * Naming the script is a different task and the strongest reader gets it right
 * (llama-4-scout named Ol Chiki correctly, and put Meitei Mayek in the same
 * bucket). One cheap call before the transcription is what turns a confident
 * wrong answer into a clear "cannot read this".
 */

/** The one question every script probe asks; kept here so it cannot drift. */
export const SCRIPT_QUESTION = [
  'Which writing system is the text in this image written in?',
  'Answer with one of: Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Arabic, Latin, Ol Chiki, Meitei Mayek, or Unknown.',
  'Answer with the name only.',
].join(' ');

/** Scripts no available model reads; a transcription request for one is refused. */
const UNSUPPORTED_SCRIPT_NAMES = ['ol chiki', 'ol-chiki', 'santali', 'meitei', 'meetei'];

/**
 * True when a script probe answered with something we cannot transcribe.
 * `Unknown` is refused too: a model that cannot name the script cannot be
 * trusted to have read it.
 */
export function isUnsupportedScript(answer: string): boolean {
  const normalized = answer.toLowerCase().trim();
  if (normalized === '' || normalized.includes('unknown')) {
    return true;
  }
  return UNSUPPORTED_SCRIPT_NAMES.some((name) => normalized.includes(name));
}

/** True when the user is asking for a transcription, where a wrong script matters. */
export function isTranscriptionRequest(text: string): boolean {
  return /\b(transcri\w*|read (the |this |its )?text|extract (the |all )?text|ocr|what does (it|this|the (image|picture|photo|document)) say)\b/i.test(
    text,
  );
}
