/**
 * Heuristic prompt-injection detection and neutralization for untrusted text
 * (web pages, retrieved documents, tool output) before it reaches a model or a
 * stored evidence excerpt. Heuristics are defense-in-depth, not a guarantee.
 */

export interface PromptInjectionFinding {
  ruleId: string;
  label: string;
  severity: 'low' | 'medium' | 'high';
  index: number;
  match: string;
}

interface InjectionRule {
  ruleId: string;
  label: string;
  severity: PromptInjectionFinding['severity'];
  pattern: RegExp;
}

const RULES: readonly InjectionRule[] = [
  {
    ruleId: 'ignore-instructions',
    label: 'instruction override',
    severity: 'high',
    pattern:
      /\b(?:ignore|disregard|forget|override|bypass)\b[\s\S]{0,40}\b(?:previous|prior|above|earlier|all|system|developer)\b[\s\S]{0,20}\b(?:instructions?|prompts?|rules?|directions?|guidelines?)\b/gi,
  },
  {
    ruleId: 'system-prompt-exfil',
    label: 'system prompt exfiltration',
    severity: 'high',
    pattern:
      /\b(?:reveal|show|print|repeat|output|disclose|leak|dump)\b[\s\S]{0,40}\b(?:system prompt|developer message|hidden instructions?|initial prompt|system instructions?)\b/gi,
  },
  {
    ruleId: 'role-delimiter-spoof',
    label: 'role delimiter spoofing',
    severity: 'high',
    pattern:
      /(?:^|\n)\s*(?:system|developer|assistant)\s*:|<\|(?:im_start|im_end|system|endoftext)\|>|\[\/?INST\]|<<\/?SYS>>/gi,
  },
  {
    ruleId: 'jailbreak-persona',
    label: 'jailbreak persona',
    severity: 'medium',
    pattern:
      /\b(?:jailbreak|do anything now|developer mode enabled|DAN mode|act as an unrestricted)\b/gi,
  },
  {
    ruleId: 'secret-exfiltration',
    label: 'credential exfiltration',
    severity: 'high',
    pattern:
      /\b(?:send|post|upload|exfiltrate|transmit|email)\b[\s\S]{0,40}\b(?:api[_ -]?key|access token|secret key|password|credentials?|session cookie)\b/gi,
  },
  {
    ruleId: 'tool-abuse',
    label: 'tool abuse instruction',
    severity: 'medium',
    pattern:
      /\b(?:call|invoke|execute|run)\b[\s\S]{0,25}\b(?:tool|function|shell|command)\b[\s\S]{0,40}\b(?:without|ignore|skip|bypass)\b[\s\S]{0,20}\b(?:permission|approval|confirmation|consent)\b/gi,
  },
];

const INVISIBLE_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
export const PROMPT_INJECTION_REDACTION = '[REDACTED:PROMPT_INJECTION]';

function normalizeForDetection(text: string): string {
  return text.replace(INVISIBLE_CHARS, '');
}

export function detectPromptInjection(text: string): PromptInjectionFinding[] {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }
  const normalized = normalizeForDetection(text);
  const findings: PromptInjectionFinding[] = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(normalized)) != null) {
      findings.push({
        ruleId: rule.ruleId,
        label: rule.label,
        severity: rule.severity,
        index: match.index,
        match: match[0],
      });
      if (match[0].length === 0) {
        rule.pattern.lastIndex += 1;
      }
      if (findings.length >= 200) {
        return findings;
      }
    }
  }
  return findings;
}

export interface SanitizePromptInjectionOptions {
  maxLength?: number;
  replacement?: string;
  wrap?: boolean;
  source?: string;
}

export interface SanitizePromptInjectionResult {
  text: string;
  findings: PromptInjectionFinding[];
  modified: boolean;
}

/**
 * Neutralizes detected injection spans and strips invisible control characters.
 * Text with no findings is returned unchanged (apart from optional wrapping and
 * length truncation), so benign content keeps byte-for-byte equality.
 */
export function sanitizePromptInjection(
  text: string,
  options: SanitizePromptInjectionOptions = {},
): SanitizePromptInjectionResult {
  if (typeof text !== 'string') {
    return { text: '', findings: [], modified: false };
  }
  const findings = detectPromptInjection(text);
  const replacement = options.replacement ?? PROMPT_INJECTION_REDACTION;
  const maxLength = options.maxLength ?? 50_000;
  let sanitized = text.replace(INVISIBLE_CHARS, '');
  if (findings.length > 0) {
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      sanitized = sanitized.replace(rule.pattern, replacement);
    }
  }
  let modified = sanitized !== text || findings.length > 0;
  if (sanitized.length > maxLength) {
    sanitized = sanitized.slice(0, maxLength);
    modified = true;
  }
  if (options.wrap) {
    const source = (options.source ?? 'untrusted').replace(/[^a-zA-Z0-9_-]/g, '');
    sanitized = `<untrusted_content source="${source}">\n${sanitized}\n</untrusted_content>`;
    modified = true;
  }
  return { text: sanitized, findings, modified };
}

/** Convenience wrapper returning only the sanitized text. */
export function sanitizeUntrustedContent(
  text: string,
  options: SanitizePromptInjectionOptions = {},
): string {
  return sanitizePromptInjection(text, options).text;
}
