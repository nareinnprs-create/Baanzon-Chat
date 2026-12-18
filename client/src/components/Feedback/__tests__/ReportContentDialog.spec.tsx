import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReportContentDialog from '../ReportContentDialog';

const mockSubmit = jest.fn();
const mockShowToast = jest.fn();

jest.mock('~/data-provider/Feedback', () => ({
  useCreateFeedbackReportMutation: () => ({ mutate: mockSubmit, isLoading: false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

describe('ReportContentDialog', () => {
  beforeEach(() => {
    mockSubmit.mockClear();
    mockShowToast.mockClear();
  });

  it('keeps submit disabled until a reason is selected', async () => {
    render(
      <ReportContentDialog
        open
        onOpenChange={jest.fn()}
        targetType="message"
        targetId="assistant-1"
        conversationId="convo-1"
        contentSnapshot="Bad answer"
      />,
    );

    const submit = await screen.findByTestId('report-submit-button');
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByTestId('report-reason-offensive'));
    expect(submit).toBeEnabled();
  });

  it('submits a content report with target fields and truncated snapshot', async () => {
    const longSnapshot = 'x'.repeat(5000);
    const onOpenChange = jest.fn();
    render(
      <ReportContentDialog
        open
        onOpenChange={onOpenChange}
        targetType="message"
        targetId="assistant-1"
        conversationId="convo-1"
        contentSnapshot={longSnapshot}
      />,
    );

    fireEvent.click(await screen.findByTestId('report-reason-spam'));
    fireEvent.change(screen.getByLabelText('com_ui_report_details_label'), {
      target: { value: 'Looks like a scam' },
    });
    fireEvent.click(screen.getByTestId('report-submit-button'));

    expect(mockSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'content_report',
        subject: 'Reported message: spam',
        message: 'Looks like a scam',
        targetType: 'message',
        targetId: 'assistant-1',
        conversationId: 'convo-1',
        reason: 'spam',
        contentSnapshot: longSnapshot.slice(0, 4000),
      }),
      expect.anything(),
    );

    const callbacks = mockSubmit.mock.calls[0][1] as { onSuccess: () => void };
    callbacks.onSuccess();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'com_ui_report_success', status: 'success' }),
      );
    });
  });

  it('shows an error toast when submission fails', async () => {
    render(
      <ReportContentDialog
        open
        onOpenChange={jest.fn()}
        targetType="agent"
        targetId="agent-1"
        contentSnapshot="Agent name"
      />,
    );

    fireEvent.click(await screen.findByTestId('report-reason-other'));
    fireEvent.click(screen.getByTestId('report-submit-button'));

    const callbacks = mockSubmit.mock.calls[0][1] as { onError: () => void };
    callbacks.onError();
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'com_ui_report_error', status: 'error' }),
      ),
    );
  });
});
