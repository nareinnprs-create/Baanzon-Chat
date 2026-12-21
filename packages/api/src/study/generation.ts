/* eslint-disable no-nested-ternary -- concise fallback expressions in this module */
import { randomUUID } from 'crypto';
import type {
  StudyDifficulty,
  StudyFlashcard,
  StudyLlm,
  StudyPlan,
  StudyPlanStep,
  StudyQuiz,
  StudyQuizQuestion,
} from './types';
import {
  STUDY_MAX_TITLE_LENGTH,
  MAX_TOPIC_LENGTH,
  clampText,
  extractKeyTerms,
  findTermInSentence,
  normalizeWhitespace,
  parseJsonFromText,
  splitSentences,
  titleFromTopic,
  truncateForPrompt,
} from './text';

export interface StudyPlanInput {
  topic: string;
  sourceText?: string;
  llm?: StudyLlm;
  signal?: AbortSignal;
  id?: string;
}

export interface StudyQuizInput {
  topic: string;
  sourceText?: string;
  plan?: StudyPlan;
  count?: number;
  difficulty?: StudyDifficulty;
  llm?: StudyLlm;
  signal?: AbortSignal;
  id?: string;
  now?: Date;
}

export interface StudyFlashcardsInput {
  topic: string;
  sourceText?: string;
  plan?: StudyPlan;
  count?: number;
  llm?: StudyLlm;
  signal?: AbortSignal;
  idPrefix?: string;
  now?: Date;
}

const PHASE_TITLES = [
  'Foundations',
  'Core Concepts',
  'Application',
  'Review and Assessment',
] as const;

const DEFAULT_DIFFICULTY: StudyDifficulty = 'medium';

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function asStringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    .map((entry) => clampText(entry, maxLength))
    .slice(0, maxItems);
}

function buildFactPool(
  topic: string,
  sourceText: string | undefined,
  plan: StudyPlan | undefined,
): Array<{ sentence: string; term: string }> {
  const facts: Array<{ sentence: string; term: string }> = [];
  const seen = new Set<string>();
  const text = sourceText?.trim() ?? '';
  const sentences = splitSentences(text);
  const terms = extractKeyTerms(`${topic} ${text}`, 24);

  for (const sentence of sentences) {
    const term = findTermInSentence(sentence, terms) ?? terms[0];
    if (!term) {
      continue;
    }
    const key = sentence.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    facts.push({ sentence, term });
  }

  if (plan) {
    for (const step of plan.steps) {
      const sentence = step.summary || step.title;
      const key = sentence.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        facts.push({ sentence, term: step.title });
      }
      for (const objective of step.objectives) {
        const objectiveKey = objective.toLowerCase();
        if (!seen.has(objectiveKey)) {
          seen.add(objectiveKey);
          facts.push({ sentence: objective, term: step.title });
        }
      }
    }
    for (const objective of plan.objectives) {
      const objectiveKey = objective.toLowerCase();
      if (!seen.has(objectiveKey)) {
        seen.add(objectiveKey);
        facts.push({ sentence: objective, term: plan.title });
      }
    }
  }

  if (facts.length === 0) {
    const topicTerms = extractKeyTerms(topic, 6);
    const focus = topicTerms.length > 0 ? topicTerms.join(', ') : topic;
    facts.push({
      sentence: `${titleFromTopic(topic)} is best understood by studying its core ideas: ${focus}.`,
      term: topicTerms[0] ?? titleFromTopic(topic),
    });
    facts.push({
      sentence: `A strong grasp of ${topic} comes from explaining each idea in your own words and testing it with examples.`,
      term: topicTerms[1] ?? titleFromTopic(topic),
    });
  }

  return facts;
}

function deterministicPlan(topic: string, sourceText: string | undefined, id: string): StudyPlan {
  const trimmedTopic = clampText(topic, MAX_TOPIC_LENGTH);
  const text = sourceText?.trim() ?? '';
  const sentences = splitSentences(text);
  const terms = extractKeyTerms(`${trimmedTopic} ${text}`, 12);
  const focusTerms = terms.length > 0 ? terms : [trimmedTopic];
  const perPhase = Math.max(1, Math.ceil(sentences.length / PHASE_TITLES.length));

  const steps: StudyPlanStep[] = PHASE_TITLES.map((phase, index) => {
    const phaseTerms = focusTerms.slice(index * 2, index * 2 + 3);
    const termsForPhase =
      phaseTerms.length > 0 ? phaseTerms : [focusTerms[index % focusTerms.length]];
    const phaseSentences = sentences.slice(index * perPhase, (index + 1) * perPhase);
    const summary =
      phaseSentences.length > 0
        ? phaseSentences.join(' ')
        : `Build a working understanding of ${termsForPhase.join(', ')} in the context of ${trimmedTopic}.`;
    const objectives = termsForPhase.map((term) =>
      index === PHASE_TITLES.length - 1
        ? `Test your recall of ${term} and connect it to the rest of ${trimmedTopic}`
        : index === 0
          ? `Define ${term} in your own words`
          : index === 1
            ? `Explain how ${term} works and why it matters`
            : `Apply ${term} to a concrete problem or example`,
    );
    return {
      id: `step-${index + 1}`,
      title: `${phase} of ${trimmedTopic}`,
      summary: clampText(summary, 1500),
      objectives: objectives.length > 0 ? objectives : [`Review ${phase.toLowerCase()} ideas`],
      estimatedMinutes: 15 + index * 5,
    };
  });

  const totalMinutes = steps.reduce((sum, step) => sum + step.estimatedMinutes, 0);
  return {
    id,
    title: `Study plan: ${titleFromTopic(trimmedTopic)}`,
    overview: text
      ? `A four-stage study plan for ${trimmedTopic}, built from your notes and focused on active recall and application.`
      : `A four-stage study plan for ${trimmedTopic}: build foundations, unpack core concepts, apply them, then review with quizzes and flashcards.`,
    objectives: focusTerms
      .slice(0, 5)
      .map((term) => `Explain ${term} accurately and apply it to new examples`),
    estimatedMinutes: totalMinutes,
    steps,
    generatedBy: 'template',
  };
}

function parseLlmPlan(raw: unknown, topic: string, id: string): StudyPlan | null {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const shape = raw as Record<string, unknown>;
  const stepsRaw = Array.isArray(shape.steps) ? shape.steps : [];
  const steps: StudyPlanStep[] = [];
  stepsRaw.forEach((entry) => {
    if (entry == null || typeof entry !== 'object') {
      return;
    }
    const step = entry as Record<string, unknown>;
    const title = typeof step.title === 'string' ? clampText(step.title, 200) : '';
    if (!title) {
      return;
    }
    const summary = typeof step.summary === 'string' ? clampText(step.summary, 1500) : '';
    const objectives = asStringArray(step.objectives, 5, 300);
    const minutesRaw = Number(step.estimatedMinutes);
    const estimatedMinutes =
      Number.isFinite(minutesRaw) && minutesRaw > 0 ? Math.min(240, Math.round(minutesRaw)) : 15;
    steps.push({
      id: `step-${steps.length + 1}`,
      title,
      summary,
      objectives: objectives.length > 0 ? objectives : [`Understand ${title}`],
      estimatedMinutes,
    });
  });
  if (steps.length < 2) {
    return null;
  }
  const limitedSteps = steps.slice(0, 8);
  const overview =
    typeof shape.overview === 'string' && shape.overview.trim() !== ''
      ? clampText(shape.overview, 3000)
      : `A guided study plan for ${topic}.`;
  const objectives = asStringArray(shape.objectives, 8, 300);
  const title =
    typeof shape.title === 'string' && shape.title.trim() !== ''
      ? clampText(shape.title, STUDY_MAX_TITLE_LENGTH)
      : `Study plan: ${titleFromTopic(topic)}`;
  return {
    id,
    title,
    overview,
    objectives: objectives.length > 0 ? objectives : limitedSteps.map((step) => step.title),
    estimatedMinutes: limitedSteps.reduce((sum, step) => sum + step.estimatedMinutes, 0),
    steps: limitedSteps,
    generatedBy: 'llm',
  };
}

export async function generateStudyPlan(input: StudyPlanInput): Promise<StudyPlan> {
  const topic = clampText(input.topic, MAX_TOPIC_LENGTH);
  const id = input.id ?? `plan-${randomUUID()}`;
  const fallback = deterministicPlan(topic, input.sourceText, id);
  if (!input.llm) {
    return fallback;
  }
  try {
    if (input.signal?.aborted) {
      throw abortError();
    }
    const material = input.sourceText?.trim()
      ? `Source material:\n${truncateForPrompt(input.sourceText, 8000)}`
      : 'No source material was provided; base the plan on the topic.';
    const prompt = [
      'You are an expert curriculum designer creating a focused, sequential study plan.',
      `Topic: ${topic}`,
      material,
      'Respond with ONLY a JSON object, no prose and no code fences, with this shape:',
      '{"title":"...","overview":"...","objectives":["..."],"steps":[{"title":"...","summary":"...","objectives":["..."],"estimatedMinutes":20}]}',
      'Include 3 to 6 steps ordered from foundations to application and review. Keep each summary under 3 sentences.',
    ].join('\n\n');
    const reply = await input.llm.complete(prompt, input.signal ?? new AbortController().signal);
    const parsed = parseLlmPlan(parseJsonFromText(reply), topic, id);
    return parsed ?? fallback;
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return fallback;
  }
}

function buildDistractors(term: string, pool: string[], topic: string): string[] {
  const normalized = term.toLowerCase();
  const distractors: string[] = [];
  const seen = new Set<string>([normalized]);
  for (const candidate of pool) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    distractors.push(candidate);
    if (distractors.length >= 3) {
      return distractors;
    }
  }
  const fallbackDistractors = [
    'an unrelated historical event',
    'a unit of measurement',
    `${topic} in a different context`,
    'a purely decorative detail',
  ];
  for (const candidate of fallbackDistractors) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    distractors.push(candidate);
    if (distractors.length >= 3) {
      break;
    }
  }
  return distractors;
}

function deterministicQuiz(
  topic: string,
  sourceText: string | undefined,
  plan: StudyPlan | undefined,
  count: number,
  difficulty: StudyDifficulty,
  id: string,
  now: Date,
): StudyQuiz {
  const facts = buildFactPool(topic, sourceText, plan);
  const termPool = Array.from(new Set(facts.map((fact) => fact.term)));
  const questions: StudyQuizQuestion[] = [];
  const mcqCount = Math.max(1, Math.ceil(count / 2));

  for (let index = 0; index < count; index += 1) {
    const fact = facts[index % facts.length];
    const wantMcq = index < mcqCount || count === 1;
    if (wantMcq) {
      const sentence = fact.sentence;
      const term = fact.term;
      const blanked = sentence.replace(new RegExp(escapeRegExp(term), 'i'), '_____');
      const distractors = buildDistractors(term, termPool, topic);
      const options = [term, ...distractors];
      const rotation = index % options.length;
      const ordered = [...options.slice(rotation), ...options.slice(0, rotation)];
      questions.push({
        id: `q-${index + 1}`,
        type: 'mcq',
        prompt:
          blanked !== sentence
            ? `Which term best completes this statement: "${blanked}"`
            : `Which concept is most closely tied to this statement: "${sentence}"`,
        options: ordered,
        answer: term,
        explanation: sentence,
      });
    } else {
      questions.push({
        id: `q-${index + 1}`,
        type: 'short',
        prompt: `In your own words, explain the role of "${fact.term}" in ${topic}.`,
        answer: fact.sentence,
        explanation: `A strong answer should capture: ${fact.sentence}`,
      });
    }
  }

  return {
    id,
    title: `Quiz: ${titleFromTopic(topic)}`,
    difficulty,
    questions,
    generatedAt: now.toISOString(),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseLlmQuiz(
  raw: unknown,
  topic: string,
  difficulty: StudyDifficulty,
  id: string,
  now: Date,
): StudyQuiz | null {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const shape = raw as Record<string, unknown>;
  const rawQuestions = Array.isArray(shape.questions) ? shape.questions : [];
  const questions: StudyQuizQuestion[] = [];
  for (const entry of rawQuestions) {
    if (entry == null || typeof entry !== 'object') {
      continue;
    }
    const item = entry as Record<string, unknown>;
    const type = item.type === 'mcq' || item.type === 'short' ? item.type : null;
    const prompt = typeof item.prompt === 'string' ? clampText(item.prompt, 2000) : '';
    const answer = typeof item.answer === 'string' ? clampText(item.answer, 2000) : '';
    if (!type || !prompt || !answer) {
      continue;
    }
    const explanation =
      typeof item.explanation === 'string' && item.explanation.trim() !== ''
        ? clampText(item.explanation, 2000)
        : undefined;
    if (type === 'mcq') {
      const options = asStringArray(item.options, 6, 500);
      if (options.length < 2) {
        continue;
      }
      const matched = options.find((option) => option.toLowerCase() === answer.toLowerCase());
      if (!matched) {
        continue;
      }
      questions.push({
        id: `q-${questions.length + 1}`,
        type,
        prompt,
        options,
        answer: matched,
        ...(explanation ? { explanation } : {}),
      });
    } else {
      questions.push({
        id: `q-${questions.length + 1}`,
        type,
        prompt,
        answer,
        ...(explanation ? { explanation } : {}),
      });
    }
  }
  if (questions.length < 2) {
    return null;
  }
  const title =
    typeof shape.title === 'string' && shape.title.trim() !== ''
      ? clampText(shape.title, STUDY_MAX_TITLE_LENGTH)
      : `Quiz: ${titleFromTopic(topic)}`;
  return {
    id,
    title,
    difficulty,
    questions: questions.slice(0, 20),
    generatedAt: now.toISOString(),
  };
}

export async function generateStudyQuiz(input: StudyQuizInput): Promise<StudyQuiz> {
  const topic = clampText(input.topic, MAX_TOPIC_LENGTH);
  const count = Math.max(3, Math.min(20, Math.round(input.count ?? 6)));
  const difficulty = input.difficulty ?? DEFAULT_DIFFICULTY;
  const id = input.id ?? `quiz-${randomUUID()}`;
  const now = input.now ?? new Date();
  const fallback = deterministicQuiz(
    topic,
    input.sourceText,
    input.plan,
    count,
    difficulty,
    id,
    now,
  );
  if (!input.llm) {
    return fallback;
  }
  try {
    if (input.signal?.aborted) {
      throw abortError();
    }
    const material = input.sourceText?.trim()
      ? `Source material:\n${truncateForPrompt(input.sourceText, 8000)}`
      : input.plan
        ? `Study plan:\n${truncateForPrompt(
            input.plan.steps.map((step) => `${step.title}: ${step.summary}`).join('\n'),
            6000,
          )}`
        : 'No source material was provided; base the quiz on the topic.';
    const prompt = [
      'You are an assessment writer creating a study quiz.',
      `Topic: ${topic}`,
      `Difficulty: ${difficulty}. Number of questions: ${count}.`,
      material,
      'Include a mix of multiple-choice (type "mcq" with exactly 4 options and the answer copied from one option) and short-answer (type "short") questions.',
      'Respond with ONLY a JSON object, no prose and no code fences:',
      '{"title":"...","questions":[{"type":"mcq","prompt":"...","options":["...","...","...","..."],"answer":"...","explanation":"..."},{"type":"short","prompt":"...","answer":"...","explanation":"..."}]}',
    ].join('\n\n');
    const reply = await input.llm.complete(prompt, input.signal ?? new AbortController().signal);
    const parsed = parseLlmQuiz(parseJsonFromText(reply), topic, difficulty, id, now);
    return parsed ?? fallback;
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return fallback;
  }
}

function deterministicFlashcards(
  topic: string,
  sourceText: string | undefined,
  plan: StudyPlan | undefined,
  count: number,
  idPrefix: string,
  now: Date,
): StudyFlashcard[] {
  const facts = buildFactPool(topic, sourceText, plan);
  const cards: StudyFlashcard[] = [];
  const seenFronts = new Set<string>();
  const termOccurrences = new Map<string, number>();
  const dueAt = now.toISOString();

  for (const fact of facts) {
    if (cards.length >= count) {
      break;
    }
    const termKey = fact.term.toLowerCase();
    const occurrence = termOccurrences.get(termKey) ?? 0;
    termOccurrences.set(termKey, occurrence + 1);
    const templates = [
      `What does "${fact.term}" mean in ${topic}?`,
      `What key idea is associated with "${fact.term}"?`,
      `How would you explain "${fact.term}" in ${topic}?`,
      `Why does "${fact.term}" matter in ${topic}?`,
    ];
    const front = templates[occurrence % templates.length];
    const key = front.toLowerCase();
    if (seenFronts.has(key)) {
      continue;
    }
    seenFronts.add(key);
    cards.push({
      id: `${idPrefix}-${cards.length + 1}`,
      front,
      back: fact.sentence,
      ease: 2.5,
      intervalDays: 0,
      dueAt,
      reviews: 0,
      lapses: 0,
    });
  }

  if (cards.length === 0) {
    cards.push({
      id: `${idPrefix}-1`,
      front: `What is the main idea of ${topic}?`,
      back: `Summarize ${topic} in your own words and connect it to one concrete example.`,
      ease: 2.5,
      intervalDays: 0,
      dueAt,
      reviews: 0,
      lapses: 0,
    });
  }

  return cards;
}

function parseLlmFlashcards(
  raw: unknown,
  topic: string,
  count: number,
  idPrefix: string,
  now: Date,
): StudyFlashcard[] | null {
  const list = Array.isArray(raw)
    ? raw
    : raw != null && typeof raw === 'object' && Array.isArray((raw as { cards?: unknown }).cards)
      ? (raw as { cards: unknown[] }).cards
      : [];
  const dueAt = now.toISOString();
  const cards: StudyFlashcard[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (cards.length >= count) {
      break;
    }
    if (entry == null || typeof entry !== 'object') {
      continue;
    }
    const card = entry as Record<string, unknown>;
    const front = typeof card.front === 'string' ? clampText(card.front, 1000) : '';
    const back = typeof card.back === 'string' ? clampText(card.back, 2000) : '';
    if (!front || !back) {
      continue;
    }
    const key = front.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    cards.push({
      id: `${idPrefix}-${cards.length + 1}`,
      front,
      back,
      ease: 2.5,
      intervalDays: 0,
      dueAt,
      reviews: 0,
      lapses: 0,
    });
  }
  if (cards.length < 2) {
    return null;
  }
  void topic;
  return cards;
}

export async function generateStudyFlashcards(
  input: StudyFlashcardsInput,
): Promise<StudyFlashcard[]> {
  const topic = clampText(input.topic, MAX_TOPIC_LENGTH);
  const count = Math.max(3, Math.min(30, Math.round(input.count ?? 8)));
  const idPrefix = input.idPrefix ?? `card-${randomUUID().slice(0, 8)}`;
  const now = input.now ?? new Date();
  const fallback = deterministicFlashcards(
    topic,
    input.sourceText,
    input.plan,
    count,
    idPrefix,
    now,
  );
  if (!input.llm) {
    return fallback;
  }
  try {
    if (input.signal?.aborted) {
      throw abortError();
    }
    const material = input.sourceText?.trim()
      ? `Source material:\n${truncateForPrompt(input.sourceText, 8000)}`
      : input.plan
        ? `Study plan:\n${truncateForPrompt(
            input.plan.steps.map((step) => `${step.title}: ${step.summary}`).join('\n'),
            6000,
          )}`
        : 'No source material was provided; base the flashcards on the topic.';
    const prompt = [
      'You are creating concise active-recall flashcards for a student.',
      `Topic: ${topic}`,
      `Create ${count} flashcards. Each front is one clear question or prompt; each back is a short, accurate answer.`,
      material,
      'Respond with ONLY a JSON object, no prose and no code fences:',
      '{"cards":[{"front":"...","back":"..."}]}',
    ].join('\n\n');
    const reply = await input.llm.complete(prompt, input.signal ?? new AbortController().signal);
    const parsed = parseLlmFlashcards(parseJsonFromText(reply), topic, count, idPrefix, now);
    return parsed ?? fallback;
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return fallback;
  }
}

function abortError(): Error {
  const error = new Error('Study generation aborted');
  error.name = 'AbortError';
  return error;
}

/** Normalizes a topic string for titles and prompts. */
export function normalizeStudyTopic(topic: string): string {
  return clampText(normalizeWhitespace(topic), MAX_TOPIC_LENGTH);
}
