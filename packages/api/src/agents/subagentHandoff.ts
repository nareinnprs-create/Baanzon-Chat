export const SUBAGENT_HANDOFF_LIMITS = {
  maxTaskChars: 4000,
  maxContextChars: 12000,
  maxConstraints: 12,
  maxConstraintChars: 300,
  maxAttachments: 20,
  maxAttachmentChars: 500,
  maxExpectedOutputChars: 2000,
} as const;

export type SubagentHandoffErrorCode = 'INVALID_HANDOFF';

export class SubagentHandoffError extends Error {
  readonly code: SubagentHandoffErrorCode;

  constructor(message: string) {
    super(message);
    this.name = 'SubagentHandoffError';
    this.code = 'INVALID_HANDOFF';
  }
}

export interface SubagentHandoffEndpoint {
  id: string;
  name?: string | null;
  description?: string | null;
}

export interface SubagentHandoffInput {
  from: SubagentHandoffEndpoint;
  to: SubagentHandoffEndpoint;
  task: string;
  context?: string | null;
  constraints?: string[];
  expectedOutput?: string | null;
  attachments?: string[];
  conversationId?: string | null;
  parentMessageId?: string | null;
}

export interface SubagentHandoff {
  version: 1;
  fromAgentId: string;
  toAgentId: string;
  conversationId: string | null;
  parentMessageId: string | null;
  task: string;
  context: string;
  constraints: string[];
  expectedOutput: string;
  attachments: string[];
  prompt: string;
  /** True when any caller-supplied field was clipped to its bound. */
  truncated: boolean;
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/\r\n?/g, '\n').trim();
}

function clip(value: string, maxChars: number): { value: string; truncated: boolean } {
  if (value.length <= maxChars) {
    return { value, truncated: false };
  }
  const slice = value.slice(0, Math.max(0, maxChars - 1)).trimEnd();
  return { value: `${slice}…`, truncated: true };
}

function cleanEndpoint(
  endpoint: SubagentHandoffEndpoint | null | undefined,
  label: string,
): { id: string; name: string } {
  const id = typeof endpoint?.id === 'string' ? endpoint.id.trim() : '';
  if (!id) {
    throw new SubagentHandoffError(`Subagent handoff requires a non-empty ${label} agent id.`);
  }
  const name =
    (typeof endpoint?.name === 'string' ? endpoint.name.trim() : '') ||
    (typeof endpoint?.description === 'string' ? endpoint.description.trim() : '') ||
    id;
  return { id, name };
}

function cleanList(
  values: string[] | undefined,
  maxItems: number,
  maxChars: number,
): {
  values: string[];
  truncated: boolean;
} {
  const cleaned: string[] = [];
  let truncated = false;
  for (const raw of values ?? []) {
    const text = cleanText(raw);
    if (!text) {
      continue;
    }
    if (cleaned.length >= maxItems) {
      truncated = true;
      break;
    }
    const clipped = clip(text, maxChars);
    truncated = truncated || clipped.truncated;
    cleaned.push(clipped.value);
  }
  return { values: cleaned, truncated };
}

function cleanOptionalId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Builds a deterministic, bounded handoff prompt for delegating a task from one
 * agent to a subagent/handoff target. Callers get the structured fields plus
 * the rendered `prompt`; validation fails closed on missing agent ids or task
 * text instead of emitting an empty handoff.
 */
export function buildSubagentHandoff(input: SubagentHandoffInput): SubagentHandoff {
  const from = cleanEndpoint(input?.from, 'source');
  const to = cleanEndpoint(input?.to, 'target');

  const rawTask = cleanText(input?.task);
  if (!rawTask) {
    throw new SubagentHandoffError('Subagent handoff requires a non-empty task.');
  }
  const task = clip(rawTask, SUBAGENT_HANDOFF_LIMITS.maxTaskChars);
  const context = clip(cleanText(input?.context), SUBAGENT_HANDOFF_LIMITS.maxContextChars);
  const expectedOutput = clip(
    cleanText(input?.expectedOutput),
    SUBAGENT_HANDOFF_LIMITS.maxExpectedOutputChars,
  );
  const constraints = cleanList(
    input?.constraints,
    SUBAGENT_HANDOFF_LIMITS.maxConstraints,
    SUBAGENT_HANDOFF_LIMITS.maxConstraintChars,
  );
  const attachments = cleanList(
    input?.attachments,
    SUBAGENT_HANDOFF_LIMITS.maxAttachments,
    SUBAGENT_HANDOFF_LIMITS.maxAttachmentChars,
  );

  const sections = [
    `You are receiving a delegated task from ${from.name}.`,
    '',
    'Task:',
    task.value,
  ];
  if (context.value) {
    sections.push('', 'Context:', context.value);
  }
  if (constraints.values.length > 0) {
    sections.push('', 'Constraints:', ...constraints.values.map((item) => `- ${item}`));
  }
  if (expectedOutput.value) {
    sections.push('', 'Expected output:', expectedOutput.value);
  }
  if (attachments.values.length > 0) {
    sections.push('', 'Attachments:', ...attachments.values.map((item) => `- ${item}`));
  }

  return {
    version: 1,
    fromAgentId: from.id,
    toAgentId: to.id,
    conversationId: cleanOptionalId(input?.conversationId),
    parentMessageId: cleanOptionalId(input?.parentMessageId),
    task: task.value,
    context: context.value,
    constraints: constraints.values,
    expectedOutput: expectedOutput.value,
    attachments: attachments.values,
    prompt: sections.join('\n'),
    truncated:
      task.truncated ||
      context.truncated ||
      expectedOutput.truncated ||
      constraints.truncated ||
      attachments.truncated,
  };
}
