import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen } from '@testing-library/react';
import FeedbackManagement from '../FeedbackManagement';

const mockModerate = jest.fn();
const mockUpdateStatus = jest.fn();
const mockShowToast = jest.fn();
let mockReports: Record<string, unknown>[] = [];

jest.mock('~/data-provider', () => ({
  useAllFeedbackReportsQuery: () => ({
    data: { feedback: mockReports },
    isLoading: false,
    error: null,
  }),
  useUpdateFeedbackStatusMutation: () => ({ mutate: mockUpdateStatus }),
  useModerateFeedbackReportMutation: () => ({ mutate: mockModerate, isLoading: false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const baseReport = {
  id: 'report-1',
  type: 'content_report',
  subject: 'Reported message: offensive',
  message: 'Hateful reply',
  status: 'open',
  submittedAt: '2024-01-01T00:00:00.000Z',
  targetType: 'message',
  targetId: 'assistant-1',
  conversationId: 'convo-1',
  reason: 'offensive',
};

describe('FeedbackManagement moderation', () => {
  beforeEach(() => {
    mockModerate.mockClear();
    mockUpdateStatus.mockClear();
    mockShowToast.mockClear();
    mockReports = [];
  });

  it('removes reported message content and shows the success toast', () => {
    mockReports = [baseReport];
    render(<FeedbackManagement />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_feedback_remove_content' }));

    expect(mockModerate).toHaveBeenCalledWith(
      { id: 'report-1', action: 'remove_content' },
      expect.anything(),
    );
    const callbacks = mockModerate.mock.calls[0][1] as { onSuccess: () => void };
    callbacks.onSuccess();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_feedback_moderation_success', status: 'success' }),
    );
  });

  it('dismisses a content report', () => {
    mockReports = [baseReport];
    render(<FeedbackManagement />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_feedback_dismiss' }));

    expect(mockModerate).toHaveBeenCalledWith(
      { id: 'report-1', action: 'dismiss' },
      expect.anything(),
    );
  });

  it('disables content removal for non-message targets', () => {
    mockReports = [{ ...baseReport, targetType: 'agent', targetId: 'agent-1' }];
    render(<FeedbackManagement />);

    expect(screen.getByRole('button', { name: 'com_ui_feedback_remove_content' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'com_ui_feedback_dismiss' })).toBeEnabled();
  });

  it('shows moderation action, date, and note on a moderated report', () => {
    mockReports = [
      {
        ...baseReport,
        status: 'resolved',
        moderationAction: 'remove_content',
        moderatedAt: '2024-03-01T00:00:00.000Z',
        moderationNote: 'Removed after review',
      },
    ];
    render(<FeedbackManagement />);

    const details = screen.getByTestId('moderation-details');
    expect(details).toHaveTextContent('com_ui_feedback_moderation_action');
    expect(details).toHaveTextContent('com_ui_feedback_moderation_action_remove_content');
    expect(details).toHaveTextContent('com_ui_feedback_moderated_at');
    expect(details).toHaveTextContent('Removed after review');
  });

  it('does not show moderation controls for ordinary feedback', () => {
    mockReports = [
      {
        id: 'report-2',
        type: 'bug',
        subject: 'Bug',
        message: 'Something broke',
        status: 'open',
      },
    ];
    render(<FeedbackManagement />);

    expect(screen.queryByRole('button', { name: 'com_ui_feedback_remove_content' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'com_ui_feedback_dismiss' })).toBeNull();
  });
});
