import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TFeedbackReport } from 'librechat-data-provider';
import MyReports from '../MyReports';

const mockRefetch = jest.fn();
let mockQueryResult: {
  data?: { feedback: TFeedbackReport[] };
  isLoading: boolean;
  isError: boolean;
  refetch: jest.Mock;
};

jest.mock('~/data-provider', () => ({
  useMyFeedbackReportsQuery: () => mockQueryResult,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const contentReport: TFeedbackReport = {
  id: 'report-1',
  type: 'content_report',
  subject: 'Reported other: spam',
  message: 'spam',
  reason: 'spam',
  status: 'resolved',
  moderationAction: 'remove_content',
  submittedAt: '2026-01-02T00:00:00.000Z',
};

describe('MyReports', () => {
  beforeEach(() => {
    mockRefetch.mockClear();
    mockQueryResult = {
      data: { feedback: [] },
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    };
  });

  it('shows a loading state', () => {
    mockQueryResult = { isLoading: true, isError: false, refetch: mockRefetch };
    render(<MyReports />);

    expect(screen.getByRole('status')).toHaveTextContent('com_ui_loading');
  });

  it('shows an empty state', () => {
    render(<MyReports />);

    expect(screen.getByText('com_ui_feedback_empty')).toBeInTheDocument();
  });

  it('shows an error state with retry', () => {
    mockQueryResult = { isLoading: false, isError: true, refetch: mockRefetch };
    render(<MyReports />);

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_feedback_load_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders the user report fields', () => {
    mockQueryResult = {
      data: { feedback: [contentReport] },
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    };
    render(<MyReports />);

    expect(screen.getByText('com_ui_feedback_my_reports')).toBeInTheDocument();
    expect(screen.getByText(contentReport.subject)).toBeInTheDocument();
    expect(screen.getByText('com_ui_feedback_status_resolved')).toBeInTheDocument();
    expect(screen.getByText(/com_ui_report_reason_spam/)).toBeInTheDocument();
    expect(
      screen.getByText(/com_ui_feedback_moderation_action_remove_content/),
    ).toBeInTheDocument();
    expect(screen.getByText(/com_ui_feedback_submitted_at/)).toHaveTextContent(
      new Date(contentReport.submittedAt!).toLocaleDateString(),
    );
  });
});
