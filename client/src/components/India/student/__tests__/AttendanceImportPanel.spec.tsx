import { request } from 'librechat-data-provider';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AttendanceImportPanel from '../AttendanceImportPanel';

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

const history = Array.from({ length: 6 }, (_, index) => ({
  id: `h${index + 1}`,
  kind: 'attendance',
  format: 'csv',
  timetableCount: 0,
  attendanceCount: 2,
  skipped: 0,
  createdAt: `2027-01-0${index + 1}T00:00:00.000Z`,
}));

const timetable = Array.from({ length: 11 }, (_, index) => ({
  id: `t${index + 1}`,
  day: 'Monday',
  startTime: '09:00',
  endTime: '10:00',
  courseCode: `CS${index + 1}`,
  courseName: 'Data Structures',
}));

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.get.mockImplementation((url: string) => {
    if (url.endsWith('/student/timetable')) return Promise.resolve({ entries: timetable });
    if (url.endsWith('/student/import/history')) return Promise.resolve({ history });
    return Promise.resolve({});
  });
});

describe('AttendanceImportPanel', () => {
  it('submits a timetable/attendance import and shows the summary', async () => {
    const onImported = jest.fn();
    api.post.mockResolvedValueOnce({
      result: {
        kind: 'attendance',
        format: 'csv',
        timetableCount: 0,
        attendanceCount: 2,
        skipped: 1,
        warnings: ['Row 3 skipped'],
        unmatchedAttendance: ['CS999'],
        updatedCourses: [{ id: 'c1', code: 'CS101' }],
      },
    });
    render(<AttendanceImportPanel onImported={onImported} />);

    fireEvent.change(screen.getByLabelText('CSV or JSON data'), {
      target: { value: 'courseCode,present,total\nCS101,8,10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('http://localhost:3080/api/india/student/import', {
        content: 'courseCode,present,total\nCS101,8,10',
      }),
    );
    expect(await screen.findByText(/Imported 0 timetable and 2 attendance/)).toBeInTheDocument();
    expect(screen.getByText(/CS999/)).toBeInTheDocument();
    expect(screen.getByText('Row 3 skipped')).toBeInTheDocument();
    expect(onImported).toHaveBeenCalled();
  });

  it('paginates timetable entries and import history', async () => {
    render(<AttendanceImportPanel onImported={jest.fn()} />);

    expect(await screen.findByText(/CS1 · Data Structures/)).toBeInTheDocument();
    expect(screen.queryByText(/CS11 · Data Structures/)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[0]);
    expect(screen.getByText(/CS11 · Data Structures/)).toBeInTheDocument();

    expect(screen.getByText(/2027-01-05/)).toBeInTheDocument();
    expect(screen.queryByText(/2027-01-06/)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[1]);
    expect(screen.getByText(/2027-01-06/)).toBeInTheDocument();
  });
});
