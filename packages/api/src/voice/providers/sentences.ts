/**
 * Streaming sentence splitter: feeds LLM deltas in, emits complete sentences
 * for TTS. Runaway text (no ender in sight) is force-split at a soft boundary
 * so first audio is never waiting on a paragraph. The first chunk also splits
 * early at a clause boundary so the first spoken audio starts before the
 * whole first sentence has streamed.
 */
export interface SentenceSplitter {
  push(delta: string): string[];
  tail(): string;
}

export interface SentenceSplitterOptions {
  /** Minimum length before an early first-clause split (default 24 chars). */
  firstClauseMinChars?: number;
  /** Maximum first chunk before a soft split when no clause punctuation appears (default 120). */
  firstClauseMaxChars?: number;
}

const CLAUSE_END_RE = /[,;:—–]\s+|\n+/g;

export function createSentenceSplitter(
  maxLen = 400,
  opts: SentenceSplitterOptions = {},
): SentenceSplitter {
  const firstClauseMin = Math.min(opts.firstClauseMinChars ?? 24, maxLen);
  const firstClauseMax = Math.min(opts.firstClauseMaxChars ?? 120, maxLen);
  let buf = '';
  let firstEmitted = false;
  return {
    push(delta: string): string[] {
      buf += delta;
      const out: string[] = [];
      // Sentence enders followed by whitespace; "3.14" survives (no space
      // after the dot), "Hello. World" splits.
      const ender = /[.!?…]+["'”’)\]]*\s+/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = ender.exec(buf)) !== null) {
        const end = m.index + m[0].length;
        const sentence = buf.slice(last, end).trim();
        if (sentence) {
          out.push(sentence);
        }
        last = end;
      }
      buf = buf.slice(last);
      if (out.length > 0) {
        firstEmitted = true;
      }
      if (!firstEmitted && buf.length >= firstClauseMin) {
        CLAUSE_END_RE.lastIndex = 0;
        let clause: RegExpExecArray | null;
        while ((clause = CLAUSE_END_RE.exec(buf)) !== null) {
          const end = clause.index + clause[0].length;
          if (end < firstClauseMin) {
            continue;
          }
          const chunk = buf.slice(0, end).trim();
          if (chunk) {
            out.push(chunk);
            firstEmitted = true;
            buf = buf.slice(end).trimStart();
          }
          break;
        }
      }
      if (!firstEmitted && firstClauseMax < maxLen && buf.length >= firstClauseMax) {
        const soft = Math.max(
          buf.lastIndexOf(', ', firstClauseMax),
          buf.lastIndexOf(' ', firstClauseMax),
        );
        const at = soft > 20 ? soft + 1 : firstClauseMax;
        const chunk = buf.slice(0, at).trim();
        if (chunk) {
          out.push(chunk);
          firstEmitted = true;
        }
        buf = buf.slice(at).trimStart();
      }
      if (buf.length >= maxLen) {
        const soft = Math.max(buf.lastIndexOf(', ', maxLen), buf.lastIndexOf(' ', maxLen));
        const at = soft > 40 ? soft + 1 : maxLen;
        const chunk = buf.slice(0, at).trim();
        if (chunk) {
          out.push(chunk);
        }
        buf = buf.slice(at).trimStart();
      }
      return out;
    },
    tail(): string {
      const t = buf.trim();
      buf = '';
      return t;
    },
  };
}
