import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import EngineeringWorkspace from '../EngineeringWorkspace';
import MedicalWorkspace from '../MedicalWorkspace';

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

const medicalCase = {
  id: 'mbbs-acs',
  program: 'MBBS',
  title: 'Acute ST-Elevation Myocardial Infarction',
  system: 'Cardiology',
  difficulty: 'medium',
  casePresentation: 'A 56-year-old man presents with chest pain.',
  history: 'Sudden onset pain.',
  examination: 'Pulse 104/min.',
  investigations: ['ECG shows ST elevation.'],
  differentialDiagnosis: [{ diagnosis: 'STEMI', rationale: 'Typical pain.' }],
  management: ['Primary PCI'],
  vivaQuestions: [
    {
      id: 'v1',
      question: 'What are the ECG criteria for STEMI?',
      answer: 'ST elevation in contiguous leads.',
    },
  ],
  learningPoints: ['Time is myocardium.'],
};

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.patch.mockReset();
  api.delete.mockReset();
});

describe('MedicalWorkspace', () => {
  it('lists cases, creates a case, attempts viva with grading and searches references', async () => {
    api.get.mockImplementation((url: string) => {
      if (url.endsWith('/student/medical/cases')) {
        return Promise.resolve({ cases: [medicalCase], disclaimers: [] });
      }
      if (url.includes('/student/medical/reference')) {
        return Promise.resolve({
          query: 'diabetes',
          references: [
            {
              id: 'icmr-diabetes',
              title: 'ICMR Type 2 Diabetes Guidelines',
              organization: 'ICMR',
              year: '2018',
              summary: 'Indian clinical practice guidance.',
              keyPoints: ['Screen annually'],
            },
          ],
          count: 1,
          disclaimers: ['Educational use only. Not a substitute for clinical judgement.'],
        });
      }
      return Promise.resolve({});
    });

    render(<MedicalWorkspace />);

    expect(await screen.findByText('Acute ST-Elevation Myocardial Infarction')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add case' }));
    fireEvent.change(screen.getByLabelText('Case title'), { target: { value: 'Dengue fever' } });
    fireEvent.change(screen.getByLabelText('Case presentation'), {
      target: { value: 'Fever with thrombocytopenia.' },
    });
    api.post.mockResolvedValueOnce({ case: { id: 'custom-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create case' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/medical/cases',
        expect.objectContaining({
          title: 'Dengue fever',
          casePresentation: 'Fever with thrombocytopenia.',
        }),
      ),
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Acute ST-Elevation Myocardial Infarction/ }),
    );
    expect(await screen.findByRole('heading', { name: 'Viva practice' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('1. What are the ECG criteria for STEMI?'), {
      target: { value: 'ST elevation in V1-V4' },
    });
    api.post.mockResolvedValueOnce({
      attempt: { id: 'att-1' },
      result: {
        totalScore: 1,
        maxScore: 1,
        percentage: 100,
        grade: 'A',
        passed: true,
        feedback: 'Good answer: covered 1/1 key points.',
        questions: [
          {
            questionId: 'v1',
            question: 'What are the ECG criteria for STEMI?',
            matchedKeywords: ['st elevation'],
            missingKeywords: [],
            modelAnswer: 'ST elevation in contiguous leads.',
          },
        ],
        disclaimers: ['Educational use only.'],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answers' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/medical/cases/mbbs-acs/attempt',
        { answers: { v1: 'ST elevation in V1-V4' } },
      ),
    );
    expect(await screen.findByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/Good answer: covered 1\/1 key points/)).toBeInTheDocument();
    expect(screen.getByText(/Model answer:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'References' }));
    expect(await screen.findByText('ICMR Type 2 Diabetes Guidelines')).toBeInTheDocument();
    expect(screen.getAllByText(/Educational use only/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Search guidelines'), { target: { value: 'diabetes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/medical/reference?q=diabetes',
      ),
    );
  });
});

describe('EngineeringWorkspace', () => {
  beforeEach(() => {
    api.get.mockImplementation((url: string) => {
      if (url.endsWith('/student/engineering/coding-practice')) {
        return Promise.resolve({
          practices: [
            {
              id: 'p1',
              track: 'dsa',
              topic: 'Hashing',
              questions: [
                {
                  id: 'q1',
                  title: 'Two Sum',
                  prompt: 'Given an array of integers nums and a target, return indices.',
                  topic: 'Hashing',
                  difficulty: 'easy',
                  hints: ['Use a hash map'],
                  approach: 'Scan once and store complements.',
                  complexity: { time: 'O(n)', space: 'O(n)' },
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({});
    });
  });

  it('generates a lab report and viva questions', async () => {
    render(<EngineeringWorkspace />);

    fireEvent.change(screen.getByLabelText('Experiment title'), { target: { value: "Ohm's law" } });
    fireEvent.change(screen.getByLabelText('Aim'), { target: { value: 'Verify Ohm law' } });
    api.post.mockResolvedValueOnce({
      report: {
        title: "Ohm's law",
        aim: 'Verify Ohm law',
        apparatus: ['Resistor', 'Voltmeter'],
        result: 'Resistance = 10 ohm',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate lab report' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/engineering/lab-report',
        expect.objectContaining({ experiment: "Ohm's law", aim: 'Verify Ohm law' }),
      ),
    );
    expect(await screen.findByText('Resistance = 10 ohm')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Viva' }));
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Thermodynamics' } });
    api.post.mockResolvedValueOnce({
      viva: {
        topic: 'Thermodynamics',
        questions: [
          {
            id: 'v1',
            question: 'What is entropy?',
            answer: 'A measure of disorder.',
            difficulty: 'easy',
          },
        ],
        tips: ['Draw diagrams'],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate viva questions' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/engineering/viva',
        expect.objectContaining({ subject: 'Thermodynamics', count: 5 }),
      ),
    );
    expect(await screen.findByText(/What is entropy\?/)).toBeInTheDocument();
  });

  it('solves a STEM problem and generates coding practice', async () => {
    render(<EngineeringWorkspace />);

    fireEvent.click(screen.getByRole('tab', { name: 'STEM Solver' }));
    fireEvent.change(screen.getByLabelText('Problem'), { target: { value: 'Solve 2x + 5 = 17' } });
    api.post.mockResolvedValueOnce({
      solution: {
        subject: 'algebra',
        problem: 'Solve 2x + 5 = 17',
        steps: [{ title: 'Isolate x', explanation: 'Subtract 5 from both sides.' }],
        answer: 'x = 6',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Solve problem' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/engineering/solve',
        { problem: 'Solve 2x + 5 = 17', subject: 'auto' },
      ),
    );
    expect(await screen.findByText('x = 6')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Practice' }));
    expect(await screen.findByText('Two Sum')).toBeInTheDocument();
    expect(screen.getByText(/Given an array of integers/)).toBeInTheDocument();

    const practiceCard = screen
      .getByRole('heading', { name: 'New practice problem' })
      .closest('section') as HTMLElement;
    fireEvent.change(within(practiceCard).getByLabelText('Topic (optional)'), {
      target: { value: 'Arrays' },
    });
    fireEvent.change(within(practiceCard).getByLabelText('Track'), { target: { value: 'gate' } });
    api.post.mockResolvedValueOnce({ practice: { id: 'p2' } });
    fireEvent.click(within(practiceCard).getByRole('button', { name: 'Generate practice' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        'http://localhost:3080/api/india/student/engineering/coding-practice',
        { track: 'gate', topic: 'Arrays', difficulty: 'medium' },
      ),
    );
  });
});
