import { callCloudflareEvalModel } from '~/evals/invoker';

export const SKILL_SAMPLE_MAX_LENGTH = 8000;

export class SkillSampleUnavailableError extends Error {
  code = 'SKILL_SAMPLE_MODEL_UNAVAILABLE' as const;
  constructor(
    message = 'skill test model is not configured (CF_ACCOUNT_ID / CF_API_TOKEN missing)',
  ) {
    super(message);
    this.name = 'SkillSampleUnavailableError';
  }
}

export interface SkillSampleSource {
  name?: unknown;
  description?: unknown;
  body?: unknown;
}

export function buildSkillSampleSystemPrompt(skill: SkillSampleSource): string {
  const parts: string[] = [];
  if (typeof skill.name === 'string' && skill.name.trim() !== '') {
    parts.push(`Skill: ${skill.name}`);
  }
  if (typeof skill.description === 'string' && skill.description.trim() !== '') {
    parts.push(`Description: ${skill.description}`);
  }
  if (typeof skill.body === 'string' && skill.body.trim() !== '') {
    parts.push(`Instructions:\n${skill.body}`);
  }
  return parts.join('\n\n');
}

export interface RunSkillSampleOptions {
  skill: SkillSampleSource;
  sampleInput: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Runs a skill's instructions against the deployment's Cloudflare text model. */
export async function runSkillSample(options: RunSkillSampleOptions): Promise<string> {
  const { skill, sampleInput } = options;
  const env = options.env ?? process.env;
  if (typeof sampleInput !== 'string' || sampleInput.trim() === '') {
    throw new Error('sampleInput must be a non-empty string');
  }
  if (sampleInput.length > SKILL_SAMPLE_MAX_LENGTH) {
    throw new Error(`sampleInput must be at most ${SKILL_SAMPLE_MAX_LENGTH} characters`);
  }
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) {
    throw new SkillSampleUnavailableError();
  }
  return await callCloudflareEvalModel(
    { system: buildSkillSampleSystemPrompt(skill), input: sampleInput },
    { env, fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs },
  );
}
