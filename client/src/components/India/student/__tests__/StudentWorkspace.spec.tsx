import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import StudentWorkspace from '../StudentWorkspace';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    apiBaseUrl: () => 'http://localhost:3080',
    request: {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const api = request as jest.Mocked<typeof request>;

function card(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  return heading.closest('section') as HTMLElement;
}

const course = {
  id: 'c1',
  code: 'CS101',
  name: 'Data Structures',
  credits: 4,
  attendancePresent: 18,
  attendanceTotal: 20,
  marks: 82,
  internalMarks: 90,
  backlog: false,
};

const summary = {
  courseCount: 1,
  totalCredits: 4,
  attendance: { percent: 90, minimumPercent: 75, safeToSkipTotal: 2, belowMinimumCount: 0 },
  academics: { cgpa: 8.5, backlogCount: 0 },
  examCountdown: null,
  studyLoad: { level: 'moderate' },
};

const examSet = {
  id: 'set1',
  exam: 'jee',
  examLabel: 'JEE',
  subject: 'Physics',
  topic: 'Units',
  negativeMarking: 0.25,
  questions: [
    {
      id: 'q1',
      question: 'The SI unit of magnetic flux is:',
      options: ['Weber (Wb)', 'Tesla (T)', 'Henry (H)', 'Coulomb (C)'],
      answer: 0,
      explanation: 'Magnetic flux is measured in weber.',
    },
  ],
};

const job = {
  id: 'j1',
  company: 'Acme Corp',
  role: 'Software Engineer',
  type: 'job',
  status: 'applied',
};

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.patch.mockReset();
  api.delete.mockReset();

  api.get.mockImplementation((url: string) => {
    if (url.endsWith('/student/semester/courses')) return Promise.resolve({ courses: [course] });
    if (url.endsWith('/student/semester/summary')) return Promise.resolve({ summary });
    if (url.endsWith('/student/exam-prep')) return Promise.resolve({ sets: [examSet] });
    if (url.endsWith('/student/exam-prep/analytics')) {
      return Promise.resolve({ analytics: { totalAttempts: 3, averageAccuracy: 72 } });
    }
    if (url.endsWith('/student/placement/jobs')) return Promise.resolve({ jobs: [job] });
    return Promise.resolve({});
  });
});

describe('StudentWorkspace', () => {
  it('manages semester courses with create, edit, delete and summary stats', async () => {
    render(<StudentWorkspace />);

    expect(await screen.findByText('Data Structures')).toBeInTheDocument();
    expect(screen.getAllByText('90%').length).toBeGreaterThan(0);
    expect(screen.getByText('8.5')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Course code'), { target: { value: 'CS102' } });
    fireEvent.change(screen.getByLabelText('Course name'), {
      target: { value: 'Operating Systems' },
    });
    api.post.mockResolvedValueOnce({ course: { id: 'c2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add course' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/semester/courses',
        expect.objectContaining({ code: 'CS102', name: 'Operating Systems', credits: 3 }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit course' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Advanced DS' } });
    api.patch.mockResolvedValueOnce({ course: { id: 'c1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update course' }));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/semester/courses/c1',
        expect.objectContaining({ code: 'CS101', name: 'Advanced DS' }),
      ),
    );

    api.delete.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Data Structures' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/semester/courses/c1',
      ),
    );
  });

  it('generates an exam set, attempts it and shows score with correct answers', async () => {
    render(<StudentWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Exam Prep' }));

    expect(await screen.findByText(/JEE · Physics/)).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('72')).toBeInTheDocument();

    api.post.mockResolvedValueOnce({ set: { id: 'set2' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Chemistry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate exam' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/exam-prep/generate',
        expect.objectContaining({
          exam: 'JEE',
          subject: 'Chemistry',
          count: 5,
          negativeMarking: 0.25,
        }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText(/The SI unit of magnetic flux is:/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('radio')[0]);
    api.post.mockResolvedValueOnce({
      attempt: { id: 'att1' },
      result: {
        score: 1,
        maxScore: 1,
        accuracy: 100,
        correct: 1,
        wrong: 0,
        percentage: 100,
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit attempt' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/exam-prep/set1/attempt',
        { answers: { q1: 0 } },
      ),
    );
    expect(await screen.findByRole('heading', { name: 'Attempt result' })).toBeInTheDocument();
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('Correct answer: Weber (Wb)')).toBeInTheDocument();
  });

  it('tracks jobs and builds ATS resume and mock interview', async () => {
    render(<StudentWorkspace />);
    fireEvent.click(screen.getByRole('tab', { name: 'Placement' }));

    expect(await screen.findByText(/Software Engineer · Acme Corp/)).toBeInTheDocument();

    const addJob = card('Add job');
    fireEvent.change(within(addJob).getByLabelText('Company'), { target: { value: 'Beta Ltd' } });
    fireEvent.change(within(addJob).getByLabelText('Role'), { target: { value: 'Data Analyst' } });
    api.post.mockResolvedValueOnce({ job: { id: 'j2' } });
    fireEvent.click(within(addJob).getByRole('button', { name: 'Add job' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/placement/jobs',
        expect.objectContaining({ company: 'Beta Ltd', role: 'Data Analyst', status: 'saved' }),
      ),
    );

    api.patch.mockResolvedValueOnce({ job: { id: 'j1', status: 'offer' } });
    fireEvent.change(screen.getByLabelText('Status for Software Engineer'), {
      target: { value: 'offer' },
    });
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/placement/jobs/j1',
        { status: 'offer' },
      ),
    );

    const atsCard = card('ATS resume builder');
    fireEvent.change(within(atsCard).getByLabelText('Full name'), {
      target: { value: 'Asha Rao' },
    });
    fireEvent.change(within(atsCard).getByLabelText('Target role'), {
      target: { value: 'Frontend Developer' },
    });
    fireEvent.change(within(atsCard).getByLabelText('Skills (comma separated)'), {
      target: { value: 'React, JavaScript' },
    });
    api.post.mockResolvedValueOnce({
      resume: {
        name: 'Asha Rao',
        summary: 'Asha Rao is a Frontend Developer candidate.',
        ats: { score: 78, grade: 'B', keywordMatchPercent: 60, missingKeywords: ['typescript'] },
      },
    });
    fireEvent.click(within(atsCard).getByRole('button', { name: 'Build ATS resume' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/placement/resume',
        expect.objectContaining({ name: 'Asha Rao', targetRole: 'Frontend Developer' }),
      ),
    );
    await waitFor(() => expect(within(atsCard).getAllByText('78').length).toBeGreaterThan(0));
    expect(within(atsCard).getAllByText('B').length).toBeGreaterThan(0);

    const interviewCard = card('Mock interview');
    fireEvent.change(within(interviewCard).getByLabelText('Role'), {
      target: { value: 'Frontend Developer' },
    });
    api.post.mockResolvedValueOnce({
      interview: {
        role: 'Frontend Developer',
        mode: 'mixed',
        questions: [
          {
            id: 'iq1',
            type: 'hr',
            question: 'Tell me about yourself.',
            tips: ['Use present-past-future'],
            modelAnswer: 'Short answer.',
          },
        ],
        preparationTips: ['Practise STAR stories'],
      },
    });
    fireEvent.click(within(interviewCard).getByRole('button', { name: 'Generate mock interview' }));

    expect(await within(interviewCard).findByText(/Tell me about yourself/)).toBeInTheDocument();
    expect(within(interviewCard).getByText('Practise STAR stories')).toBeInTheDocument();
  });
});
