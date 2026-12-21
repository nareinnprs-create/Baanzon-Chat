import type { StudyLlm, StudyPlan, StudyPlanStep, StudySessionMessage } from './types';
import { extractKeyTerms, truncateForPrompt } from './text';

export interface TutorTurnInput {
  topic: string;
  plan?: StudyPlan;
  history: StudySessionMessage[];
  message: string;
  llm?: StudyLlm;
  signal?: AbortSignal;
}

export interface TutorTurnResult {
  reply: string;
  generatedBy: 'llm' | 'template';
}

function pickFocusStep(
  plan: StudyPlan | undefined,
  message: string,
  history: StudySessionMessage[],
): StudyPlanStep | null {
  const steps = plan?.steps ?? [];
  if (steps.length === 0) {
    return null;
  }
  const messageTerms = new Set(extractKeyTerms(message, 12));
  let best: { step: StudyPlanStep; score: number } | null = null;
  for (const step of steps) {
    const stepText = `${step.title} ${step.summary} ${step.objectives.join(' ')}`.toLowerCase();
    let score = 0;
    for (const term of messageTerms) {
      if (stepText.includes(term)) {
        score += 1;
      }
    }
    if (best == null || score > best.score) {
      best = { step, score };
    }
  }
  if (best != null && best.score > 0) {
    return best.step;
  }
  const turnIndex = history.filter((entry) => entry.role === 'user').length;
  return steps[turnIndex % steps.length];
}

function deterministicReply(
  topic: string,
  plan: StudyPlan | undefined,
  history: StudySessionMessage[],
  message: string,
): string {
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();
  const step = pickFocusStep(plan, trimmed, history);
  const objective = step?.objectives?.[0] ?? `the core ideas of ${topic}`;
  const focus = step?.title ?? topic;
  const userTurns = history.filter((entry) => entry.role === 'user').length;

  if (/i (don'?t|do not) know|not sure|no idea|stuck|confused|help/.test(lower)) {
    return `No problem — let's take it one step at a time. Think about "${focus}". Start with what you remember about ${objective.toLowerCase()}. What is the first thing that comes to mind, even if you are not certain?`;
  }

  if (
    trimmed.endsWith('?') ||
    /^(what|why|how|when|where|which|who|explain|define|describe)\b/.test(lower)
  ) {
    const prompts = [
      `Good question. Rather than giving the answer, let's reason it out. What do you already know about "${focus}"? Try to connect it to ${objective.toLowerCase()} before we go further.`,
      `Let's unpack that. Think about how "${focus}" fits into ${topic}. What example from your notes or daily life could illustrate it?`,
      `Try this: state in one sentence what "${focus}" is, then tell me why it matters for ${topic}. What would you say first?`,
    ];
    return prompts[userTurns % prompts.length];
  }

  if (trimmed.split(/\s+/).length <= 2) {
    return `Can you say a little more about "${trimmed}"? In the context of "${focus}", what do you think happens and why?`;
  }

  const probes = [
    `You're thinking in the right direction about "${focus}". What evidence or example supports that claim? How would you explain it to someone new to ${topic}?`,
    `Nice start. Now push it one step further: how does your point about "${focus}" connect to ${objective.toLowerCase()}? What might be a counterexample?`,
    `Good reflection. If you had to test your understanding of "${focus}" with one problem or example, what would it be — and what result would confirm your reasoning?`,
  ];
  return probes[userTurns % probes.length];
}

export async function runTutorTurn(input: TutorTurnInput): Promise<TutorTurnResult> {
  const topic = input.topic.trim();
  const fallback = deterministicReply(topic, input.plan, input.history, input.message);
  if (!input.llm) {
    return { reply: fallback, generatedBy: 'template' };
  }
  try {
    if (input.signal?.aborted) {
      throw abortError();
    }
    const planOutline = input.plan
      ? truncateForPrompt(
          input.plan.steps
            .map((step, index) => `${index + 1}. ${step.title} — ${step.summary}`)
            .join('\n'),
          3000,
        )
      : 'No plan yet.';
    const recentHistory = input.history
      .slice(-10)
      .map((entry) => `${entry.role === 'user' ? 'Student' : 'Tutor'}: ${entry.content}`)
      .join('\n');
    const prompt = [
      'You are a Socratic study tutor. Guide the student to the answer with hints and one focused question at a time.',
      'Never give the final answer outright unless the student has made a clear attempt and still needs a concise correction.',
      'Keep replies under 120 words, warm and concrete, and reference the study plan when useful.',
      `Topic: ${topic}`,
      `Study plan:\n${planOutline}`,
      recentHistory ? `Conversation so far:\n${recentHistory}` : '',
      `Student: ${truncateForPrompt(input.message, 2000)}`,
      'Tutor:',
    ]
      .filter(Boolean)
      .join('\n\n');
    const reply = (
      await input.llm.complete(prompt, input.signal ?? new AbortController().signal)
    ).trim();
    if (!reply) {
      return { reply: fallback, generatedBy: 'template' };
    }
    return { reply: reply.slice(0, 4000), generatedBy: 'llm' };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    return { reply: fallback, generatedBy: 'template' };
  }
}

function abortError(): Error {
  const error = new Error('Study tutor turn aborted');
  error.name = 'AbortError';
  return error;
}
