import { createStore, Provider as JotaiProvider } from 'jotai';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type {
  PortableStudySet,
  StudyFlashcard,
  StudyPlan,
  StudyProgressSummary,
  StudyQuiz,
  StudyQuizAttempt,
  StudySession,
  StudySet,
} from '../types';
import type { StudyExecutor } from '../api';
import { STUDY_LABELS } from '../labels';
import StudyView from '../StudyView';
import i18nJson from '../i18n.json';
import i18n from '~/locales/i18n';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));
jest.mock('~/utils', () => ({
  cn: (...inputs: unknown[]) => inputs.filter(Boolean).join(' '),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), log: jest.fn(), debug: jest.fn() },
}));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const fallbacks = i18nJson as Record<string, string>;
const L = Object.fromEntries(
  Object.entries(STUDY_LABELS).map(([name, key]) => [
    name,
    t(key, { defaultValue: fallbacks[key] }),
  ]),
) as Record<keyof typeof STUDY_LABELS, string>;

function l(key: keyof typeof STUDY_LABELS, values?: TOptions): string {
  return t(STUDY_LABELS[key], { defaultValue: fallbacks[STUDY_LABELS[key]], ...values });
}

function makePlan(): StudyPlan {
  return {
    id: 'plan-1',
    title: 'Study plan: Photosynthesis',
    overview: 'A four-stage plan.',
    objectives: ['Explain chlorophyll'],
    estimatedMinutes: 30,
    generatedBy: 'template',
    steps: [
      {
        id: 'step-1',
        title: 'Foundations of photosynthesis',
        summary: 'Light energy becomes chemical energy.',
        objectives: ['Define chlorophyll'],
        estimatedMinutes: 15,
      },
      {
        id: 'step-2',
        title: 'Core concepts of photosynthesis',
        summary: 'The Calvin cycle fixes carbon dioxide.',
        objectives: ['Explain the Calvin cycle'],
        estimatedMinutes: 15,
      },
    ],
  };
}

function makeQuiz(): StudyQuiz {
  return {
    id: 'quiz-1',
    title: 'Quiz: Photosynthesis',
    difficulty: 'medium',
    generatedAt: '2026-03-01T12:00:00.000Z',
    questions: [
      {
        id: 'q-1',
        type: 'mcq',
        prompt: 'Which pigment absorbs light?',
        options: ['Chlorophyll', 'Glucose'],
        answer: 'Chlorophyll',
      },
      {
        id: 'q-2',
        type: 'short',
        prompt: 'What does the Calvin cycle fix?',
        answer: 'Carbon dioxide',
      },
    ],
  };
}

function makeCards(): StudyFlashcard[] {
  return [
    {
      id: 'card-1',
      front: 'What is chlorophyll?',
      back: 'A light-absorbing pigment.',
      ease: 2.5,
      intervalDays: 0,
      dueAt: '2026-03-01T12:00:00.000Z',
      reviews: 0,
      lapses: 0,
    },
    {
      id: 'card-2',
      front: 'What is the Calvin cycle?',
      back: 'A cycle that fixes carbon dioxide.',
      ease: 2.5,
      intervalDays: 0,
      dueAt: '2026-03-01T12:00:00.000Z',
      reviews: 0,
      lapses: 0,
    },
  ];
}

function makeSummary(mastery = 0): StudyProgressSummary {
  return {
    setId: 'set-1',
    mastery,
    planSteps: { completed: 0, total: 2, percent: 0 },
    quizzes: { count: 1, attempts: 0, averagePercent: 0, bestPercent: 0, lastPercent: null },
    flashcards: { total: 2, due: 2, reviewed: 0, mastered: 0 },
    lastActivityAt: null,
  };
}

function makeSet(overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: 'set-1',
    userId: 'user-1',
    title: 'Photosynthesis',
    topic: 'photosynthesis',
    sourceType: 'topic',
    plan: makePlan(),
    quizzes: [makeQuiz()],
    flashcards: makeCards(),
    progress: {
      mastery: 0,
      completedStepIds: [],
      quizAttempts: [],
      cardsReviewed: 0,
    },
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
    ...overrides,
  };
}

function makeExecutor(overrides: Partial<StudyExecutor> = {}): StudyExecutor {
  return {
    listSets: jest.fn(async () => [makeSet()]),
    getSet: jest.fn(async () => makeSet()),
    createSet: jest.fn(async () => makeSet({ id: 'set-2', title: 'Cells', topic: 'cells' })),
    updateSet: jest.fn(async (_id, patch) => makeSet(patch)),
    deleteSet: jest.fn(async () => undefined),
    regeneratePlan: jest.fn(async () => makeSet()),
    generateQuiz: jest.fn(async () => ({ set: makeSet(), quiz: makeQuiz() })),
    generateFlashcards: jest.fn(async () => ({ set: makeSet(), flashcards: makeCards() })),
    gradeQuiz: jest.fn(async (_id, _quizId, answers) => {
      const attempt: StudyQuizAttempt = {
        id: 'attempt-1',
        quizId: 'quiz-1',
        quizTitle: 'Quiz: Photosynthesis',
        score: 2,
        total: 2,
        percent: 100,
        completedAt: '2026-03-01T12:00:00.000Z',
        answers: [
          {
            questionId: 'q-1',
            answer: answers['q-1'] ?? '',
            correct: true,
            score: 1,
            feedback: 'Correct.',
            expectedAnswer: 'Chlorophyll',
          },
          {
            questionId: 'q-2',
            answer: answers['q-2'] ?? '',
            correct: true,
            score: 1,
            feedback: 'Good answer — you captured the key ideas.',
            expectedAnswer: 'Carbon dioxide',
          },
        ],
      };
      return {
        attempt,
        set: makeSet({
          progress: { ...makeSet().progress, quizAttempts: [attempt], mastery: 100 },
        }),
        progress: {
          ...makeSummary(100),
          quizzes: {
            count: 1,
            attempts: 1,
            averagePercent: 100,
            bestPercent: 100,
            lastPercent: 100,
          },
        },
      };
    }),
    reviewFlashcard: jest.fn(async (_id, cardId, rating) => {
      const card = makeCards().find((entry) => entry.id === cardId) as StudyFlashcard;
      const updated = {
        ...card,
        reviews: 1,
        intervalDays: rating === 'easy' ? 3 : 1,
        lastRating: rating,
      };
      return {
        card: updated,
        set: makeSet({
          flashcards: makeCards().map((entry) => (entry.id === cardId ? updated : entry)),
          progress: { ...makeSet().progress, cardsReviewed: 1 },
        }),
        progress: {
          ...makeSummary(20),
          flashcards: { total: 2, due: 1, reviewed: 1, mastered: 0 },
        },
      };
    }),
    setStepCompleted: jest.fn(async (_id, stepId, completed) => ({
      set: makeSet({
        progress: {
          ...makeSet().progress,
          completedStepIds: completed ? [stepId] : [],
          mastery: completed ? 10 : 0,
        },
      }),
      progress: {
        ...makeSummary(completed ? 10 : 0),
        planSteps: { completed: completed ? 1 : 0, total: 2, percent: completed ? 50 : 0 },
      },
    })),
    sendTutorMessage: jest.fn(async (_id, message, sessionId) => {
      const session: StudySession = {
        id: sessionId ?? 'session-1',
        userId: 'user-1',
        setId: 'set-1',
        kind: 'tutor',
        status: 'active',
        messages: [
          { role: 'user', content: message, at: '2026-03-01T12:00:00.000Z' },
          {
            role: 'assistant',
            content: 'What do you already know about chlorophyll?',
            at: '2026-03-01T12:00:01.000Z',
          },
        ],
        createdAt: '2026-03-01T12:00:00.000Z',
        updatedAt: '2026-03-01T12:00:01.000Z',
      };
      return { session, reply: session.messages[1].content };
    }),
    listSessions: jest.fn(async () => []),
    getSession: jest.fn(async () => ({
      id: 'session-old',
      userId: 'user-1',
      setId: 'set-1',
      kind: 'tutor' as const,
      status: 'active' as const,
      messages: [
        { role: 'user' as const, content: 'Earlier question', at: '2026-03-01T10:00:00.000Z' },
      ],
      createdAt: '2026-03-01T10:00:00.000Z',
      updatedAt: '2026-03-01T10:00:00.000Z',
    })),
    deleteSession: jest.fn(async () => undefined),
    getProgress: jest.fn(async () => makeSummary(42)),
    exportSet: jest.fn(
      async () =>
        ({
          formatVersion: 1,
          exportedAt: '2026-03-01T12:00:00.000Z',
          title: 'Photosynthesis',
          topic: 'photosynthesis',
          sourceType: 'topic',
          plan: makePlan(),
          quizzes: [makeQuiz()],
          flashcards: makeCards(),
        }) as PortableStudySet,
    ),
    importSet: jest.fn(async () => makeSet({ id: 'set-imported', title: 'Imported set' })),
    ...overrides,
  };
}

function renderView(executor: StudyExecutor) {
  const store = createStore();
  const result = render(
    <JotaiProvider store={store}>
      <StudyView executor={executor} />
    </JotaiProvider>,
  );
  return { store, ...result };
}

async function renderLoaded(executor: StudyExecutor) {
  const result = renderView(executor);
  await screen.findByRole('tab', { name: L.tabPlan });
  return result;
}

describe('StudyView', () => {
  it('loads sets, resumes the latest one and shows the plan tab', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    expect(executor.listSets).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: L.title })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: L.tabPlan })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Foundations of photosynthesis')).toBeInTheDocument();
    expect(screen.getByText('Core concepts of photosynthesis')).toBeInTheDocument();
  });

  it('creates a study set from a topic', async () => {
    const executor = makeExecutor({ listSets: jest.fn(async () => []) });
    renderView(executor);

    const topicInput = await screen.findByLabelText(L.topicLabel);
    fireEvent.change(topicInput, { target: { value: 'Cell biology' } });
    fireEvent.click(screen.getByTestId('study-create-submit'));

    await waitFor(() => {
      expect(executor.createSet).toHaveBeenCalledWith({
        topic: 'Cell biology',
        sourceType: 'topic',
      });
    });
    expect(await screen.findByRole('tab', { name: L.tabPlan })).toBeInTheDocument();
  });

  it('creates a study set from pasted notes', async () => {
    const executor = makeExecutor({ listSets: jest.fn(async () => []) });
    renderView(executor);

    const notes = await screen.findByLabelText(L.notesLabel);
    fireEvent.change(notes, { target: { value: 'Mitochondria produce ATP.' } });
    fireEvent.click(screen.getByTestId('study-create-submit'));

    await waitFor(() => {
      expect(executor.createSet).toHaveBeenCalledWith({
        sourceText: 'Mitochondria produce ATP.',
        sourceType: 'notes',
      });
    });
  });

  it('marks a plan step complete through the executor', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    const checkbox = screen.getByRole('checkbox', {
      name: `${L.planStepMark}: Foundations of photosynthesis`,
    });
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(executor.setStepCompleted).toHaveBeenCalledWith('set-1', 'step-1', true);
    });
    expect(await screen.findByText(L.planStepDone)).toBeInTheDocument();
  });

  it('runs a quiz: selects answers, submits, and shows graded feedback', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    fireEvent.click(screen.getByRole('tab', { name: L.tabQuiz }));
    expect(await screen.findByText(/Which pigment absorbs light\?/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Chlorophyll' }));
    fireEvent.click(screen.getByTestId('study-quiz-next'));
    expect(await screen.findByText(/What does the Calvin cycle fix\?/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(L.quizShortLabel), {
      target: { value: 'Carbon dioxide' },
    });
    fireEvent.click(screen.getByTestId('study-quiz-submit'));

    await waitFor(() => {
      expect(executor.gradeQuiz).toHaveBeenCalledWith('set-1', 'quiz-1', {
        'q-1': 'Chlorophyll',
        'q-2': 'Carbon dioxide',
      });
    });
    expect(await screen.findByText(L.quizResultTitle)).toBeInTheDocument();
    expect(screen.getByTestId('study-quiz-percent')).toHaveTextContent('100%');
    expect(screen.getAllByText(L.quizCorrect)).toHaveLength(2);
  });

  it('blocks quiz submission until every question is answered', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    fireEvent.click(screen.getByRole('tab', { name: L.tabQuiz }));
    await screen.findByText(/Which pigment absorbs light\?/);
    fireEvent.click(screen.getByRole('radio', { name: 'Chlorophyll' }));
    fireEvent.click(screen.getByTestId('study-quiz-next'));
    fireEvent.click(screen.getByTestId('study-quiz-submit'));

    expect(await screen.findByText(L.quizAnswerRequired)).toBeInTheDocument();
    expect(executor.gradeQuiz).not.toHaveBeenCalled();
  });

  it('flips a flashcard and records a spaced-repetition rating', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    fireEvent.click(screen.getByRole('tab', { name: L.tabFlashcards }));
    expect(await screen.findByText('What is chlorophyll?')).toBeInTheDocument();
    expect(screen.queryByText('A light-absorbing pigment.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('study-flashcard'));
    expect(await screen.findByText('A light-absorbing pigment.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('study-flashcard-good'));
    await waitFor(() => {
      expect(executor.reviewFlashcard).toHaveBeenCalledWith('set-1', 'card-1', 'good');
    });
    expect(await screen.findByText('What is the Calvin cycle?')).toBeInTheDocument();
    expect(screen.getByTestId('study-flashcards-progress')).toHaveTextContent(
      l('flashcardsProgress', { current: 2, total: 2 }),
    );
  });

  it('sends a Socratic tutor message and resumes a saved session', async () => {
    const executor = makeExecutor({
      listSessions: jest.fn(async () => [
        {
          id: 'session-old',
          userId: 'user-1',
          setId: 'set-1',
          kind: 'tutor' as const,
          status: 'active' as const,
          messages: [],
          createdAt: '2026-03-01T10:00:00.000Z',
          updatedAt: '2026-03-01T10:00:00.000Z',
        },
      ]),
    });
    await renderLoaded(executor);

    fireEvent.click(screen.getByRole('tab', { name: L.tabTutor }));
    const input = await screen.findByLabelText(L.tutorPlaceholder);
    fireEvent.change(input, { target: { value: 'What is chlorophyll?' } });
    fireEvent.click(screen.getByTestId('study-tutor-send'));

    await waitFor(() => {
      expect(executor.sendTutorMessage).toHaveBeenCalledWith(
        'set-1',
        'What is chlorophyll?',
        undefined,
      );
    });
    const log = await screen.findByRole('log');
    expect(
      await within(log).findByText('What do you already know about chlorophyll?'),
    ).toBeInTheDocument();
    expect(within(log).getByText('What is chlorophyll?')).toBeInTheDocument();

    const sessions = await screen.findByRole('complementary', { name: L.tutorSessions });
    fireEvent.click(
      within(sessions).getByRole('button', {
        name: new RegExp(L.tutorSessionLabel.replace('{{index}}', '1')),
      }),
    );
    await waitFor(() => {
      expect(executor.getSession).toHaveBeenCalledWith('session-old');
    });
    expect(await within(log).findByText('Earlier question')).toBeInTheDocument();
  });

  it('renders the progress dashboard from the progress endpoint', async () => {
    const executor = makeExecutor();
    await renderLoaded(executor);

    fireEvent.click(screen.getByRole('tab', { name: L.tabProgress }));
    await waitFor(() => {
      expect(executor.getProgress).toHaveBeenCalledWith('set-1');
    });
    expect(await screen.findByTestId('study-mastery')).toHaveTextContent('42%');
    expect(
      screen.getByText(l('progressPlanValue', { completed: 0, total: 2 })),
    ).toBeInTheDocument();
  });

  it('exports the active set and imports a JSON file', async () => {
    const createObjectURL = jest.fn(() => 'blob:study');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const executor = makeExecutor();
    await renderLoaded(executor);

    fireEvent.click(screen.getByTestId('study-export'));
    await waitFor(() => {
      expect(executor.exportSet).toHaveBeenCalledWith('set-1');
    });
    expect(clickSpy).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();

    const file = new File(['{"topic":"cells"}'], 'cells.study.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('{"topic":"cells"}') });
    const input = screen.getByTestId('study-import-input');
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    await waitFor(() => {
      expect(executor.importSet).toHaveBeenCalledWith({ topic: 'cells' });
    });
    expect(await screen.findByRole('status')).toHaveTextContent(L.importDone);
    clickSpy.mockRestore();
  });

  it('shows a retryable error when loading fails', async () => {
    const executor = makeExecutor({
      listSets: jest
        .fn()
        .mockRejectedValueOnce(new Error('Study Mode is unavailable right now.'))
        .mockResolvedValueOnce([makeSet()]),
    });
    renderView(executor);

    expect(await screen.findByText('Study Mode is unavailable right now.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: L.retry }));
    expect(await screen.findByRole('tab', { name: L.tabPlan })).toBeInTheDocument();
  });
});
