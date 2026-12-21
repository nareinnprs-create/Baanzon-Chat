/* eslint-disable no-nested-ternary -- concise fallback expressions in this module */
import { randomUUID } from 'crypto';
import type {
  StudyQuiz,
  StudyQuizAnswerResult,
  StudyQuizAttempt,
  StudyQuizQuestion,
} from './types';
import { extractKeyTerms, normalizeWhitespace } from './text';

export interface GradeQuizAttemptOptions {
  id?: string;
  now?: Date;
}

function normalizeAnswer(value: string): string {
  return normalizeWhitespace(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, '')
    .replace(/^(a|an|the)\s+/, '')
    .trim();
}

function resolveMcqSelection(question: StudyQuizQuestion, rawAnswer: string): string | null {
  const options = Array.isArray(question.options) ? question.options : [];
  const trimmed = rawAnswer.trim();
  if (!trimmed || options.length === 0) {
    return null;
  }
  const letter = /^([a-z])$/i.exec(trimmed);
  if (letter) {
    const index = letter[1].toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0);
    if (index >= 0 && index < options.length) {
      return options[index];
    }
  }
  const numeric = /^(\d{1,2})$/.exec(trimmed);
  if (numeric) {
    const index = Number(numeric[1]) - 1;
    if (index >= 0 && index < options.length) {
      return options[index];
    }
  }
  const normalized = normalizeAnswer(trimmed);
  return options.find((option) => normalizeAnswer(option) === normalized) ?? trimmed;
}

function resolveExpectedMcqAnswer(question: StudyQuizQuestion): string {
  const options = Array.isArray(question.options) ? question.options : [];
  const normalized = normalizeAnswer(question.answer);
  const match = options.find((option) => normalizeAnswer(option) === normalized);
  if (match) {
    return match;
  }
  const letter = /^([a-z])$/i.exec(question.answer.trim());
  if (letter) {
    const index = letter[1].toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0);
    if (index >= 0 && index < options.length) {
      return options[index];
    }
  }
  return question.answer;
}

function gradeMcq(question: StudyQuizQuestion, rawAnswer: string): StudyQuizAnswerResult {
  const expected = resolveExpectedMcqAnswer(question);
  const selected = resolveMcqSelection(question, rawAnswer);
  const correct =
    selected != null &&
    normalizeAnswer(selected) === normalizeAnswer(expected) &&
    rawAnswer.trim() !== '';
  return {
    questionId: question.id,
    answer: rawAnswer,
    correct,
    score: correct ? 1 : 0,
    feedback: correct
      ? 'Correct.'
      : rawAnswer.trim() === ''
        ? `No answer given. The correct answer is "${expected}".`
        : `Not quite. The correct answer is "${expected}".`,
    expectedAnswer: expected,
  };
}

function gradeShortAnswer(question: StudyQuizQuestion, rawAnswer: string): StudyQuizAnswerResult {
  const expected = question.answer;
  const normalizedExpected = normalizeAnswer(expected);
  const normalizedGiven = normalizeAnswer(rawAnswer);
  if (!normalizedGiven) {
    return {
      questionId: question.id,
      answer: rawAnswer,
      correct: false,
      score: 0,
      feedback: 'No answer given.',
      expectedAnswer: expected,
    };
  }
  if (normalizedGiven === normalizedExpected) {
    return {
      questionId: question.id,
      answer: rawAnswer,
      correct: true,
      score: 1,
      feedback: 'Correct — that matches the model answer.',
      expectedAnswer: expected,
    };
  }

  const keyTerms = extractKeyTerms(expected, 8);
  if (keyTerms.length === 0) {
    const contains =
      normalizedExpected.includes(normalizedGiven) || normalizedGiven.includes(normalizedExpected);
    return {
      questionId: question.id,
      answer: rawAnswer,
      correct: contains,
      score: contains ? 1 : 0,
      feedback: contains ? 'Correct.' : `Compare your answer with the model answer: "${expected}".`,
      expectedAnswer: expected,
    };
  }

  const givenWords = new Set(normalizedGiven.split(/[\s'-]+/).filter(Boolean));
  let matched = 0;
  for (const term of keyTerms) {
    if (givenWords.has(term) || normalizedGiven.includes(term)) {
      matched += 1;
    }
  }
  const ratio = matched / keyTerms.length;
  const correct = ratio >= 0.5;
  const score = Math.min(1, Math.round(ratio * 100) / 100);
  const feedback = correct
    ? 'Good answer — you captured the key ideas.'
    : `Your answer is missing some key ideas. Compare it with the model answer: "${expected}".`;
  return {
    questionId: question.id,
    answer: rawAnswer,
    correct,
    score: correct ? Math.max(0.5, score) : score,
    feedback,
    expectedAnswer: expected,
  };
}

export function gradeQuestion(
  question: StudyQuizQuestion,
  rawAnswer: string | undefined,
): StudyQuizAnswerResult {
  const answer = typeof rawAnswer === 'string' ? rawAnswer : '';
  return question.type === 'mcq' ? gradeMcq(question, answer) : gradeShortAnswer(question, answer);
}

export function gradeQuizAttempt(
  quiz: StudyQuiz,
  answers: Record<string, string> | Array<{ questionId: string; answer: string }>,
  options: GradeQuizAttemptOptions = {},
): StudyQuizAttempt {
  const byQuestion = new Map<string, string>();
  if (Array.isArray(answers)) {
    for (const entry of answers) {
      if (entry && typeof entry.questionId === 'string') {
        byQuestion.set(entry.questionId, typeof entry.answer === 'string' ? entry.answer : '');
      }
    }
  } else if (answers != null && typeof answers === 'object') {
    for (const [questionId, answer] of Object.entries(answers)) {
      byQuestion.set(questionId, typeof answer === 'string' ? answer : '');
    }
  }

  const results = quiz.questions.map((question) =>
    gradeQuestion(question, byQuestion.get(question.id) ?? ''),
  );
  const total = results.length;
  const score = results.reduce((sum, result) => sum + result.score, 0);
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  const now = options.now ?? new Date();
  return {
    id: options.id ?? `attempt-${randomUUID()}`,
    quizId: quiz.id,
    quizTitle: quiz.title,
    score: Math.round(score * 100) / 100,
    total,
    percent,
    answers: results,
    completedAt: now.toISOString(),
  };
}
