import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TMediaAnalysis } from 'librechat-data-provider';
import MediaAnalysisPanel from '../MediaAnalysisPanel';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: { ...actual.dataService, analyzeFile: jest.fn() },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const analysis: TMediaAnalysis = {
  kind: 'audio',
  mimeType: 'audio/wav',
  summary: 'Customer asks for an invoice.',
  transcript: 'Please send the invoice by Friday.',
  segments: [
    { text: 'Please send the invoice', startMs: 0, endMs: 1200 },
    { text: 'by Friday.', startMs: 1200, endMs: 2400 },
  ],
};

describe('MediaAnalysisPanel', () => {
  it('analyzes a file with a loading state and renders summary, transcript and segments', async () => {
    const gate = deferred<TMediaAnalysis>();
    const analyze = jest.fn(() => gate.promise);
    render(<MediaAnalysisPanel fileId="file-1" analyze={analyze} />);

    fireEvent.click(screen.getByTestId('media-analysis-button'));

    expect(analyze).toHaveBeenCalledWith('file-1');
    expect(screen.getByTestId('media-analysis-button')).toBeDisabled();
    expect(screen.getByTestId('media-analysis-button')).toHaveTextContent('Analyzing...');

    await act(async () => {
      gate.resolve(analysis);
    });

    expect(await screen.findByTestId('media-analysis-result')).toBeInTheDocument();
    expect(screen.getByTestId('media-analysis-summary')).toHaveTextContent(
      'Customer asks for an invoice.',
    );
    expect(screen.getByTestId('media-analysis-transcript')).toHaveTextContent(
      'Please send the invoice by Friday.',
    );
    const segments = screen.getByTestId('media-analysis-segments');
    expect(segments).toHaveTextContent('0:00.0 – 0:01.2');
    expect(segments).toHaveTextContent('Please send the invoice');
    expect(segments).toHaveTextContent('by Friday.');
  });

  it('shows the NOT_CONFIGURED state when media analysis is unavailable', async () => {
    const analyze = jest.fn().mockRejectedValue({
      response: { status: 503, data: { error: 'NOT_CONFIGURED' } },
    });
    render(<MediaAnalysisPanel fileId="file-2" analyze={analyze} />);

    fireEvent.click(screen.getByTestId('media-analysis-button'));

    expect(await screen.findByTestId('media-analysis-not-configured')).toHaveTextContent(
      "Media analysis isn't configured right now.",
    );
  });

  it('shows an error state for other failures and supports retrying', async () => {
    const analyze = jest
      .fn()
      .mockRejectedValueOnce({ response: { status: 502, data: { message: 'Upstream down' } } })
      .mockResolvedValueOnce(analysis);
    render(<MediaAnalysisPanel fileId="file-3" analyze={analyze} />);

    fireEvent.click(screen.getByTestId('media-analysis-button'));
    expect(await screen.findByTestId('media-analysis-error')).toHaveTextContent('Upstream down');

    fireEvent.click(screen.getByTestId('media-analysis-button'));
    await waitFor(() => expect(screen.getByTestId('media-analysis-result')).toBeInTheDocument());
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it('shows the unsupported state for non-media files', async () => {
    const analyze = jest.fn().mockRejectedValue({
      response: { status: 415, data: { error: 'UNSUPPORTED_MEDIA_TYPE' } },
    });
    render(<MediaAnalysisPanel fileId="file-4" analyze={analyze} />);

    fireEvent.click(screen.getByTestId('media-analysis-button'));

    expect(await screen.findByTestId('media-analysis-error')).toHaveTextContent(
      "This file type can't be analyzed.",
    );
  });

  it('re-analyzes with force to refresh a cached result', async () => {
    const analyze = jest.fn().mockResolvedValue(analysis);
    render(<MediaAnalysisPanel fileId="file-5" analyze={analyze} />);

    fireEvent.click(screen.getByTestId('media-analysis-button'));
    await screen.findByTestId('media-analysis-result');
    expect(analyze).toHaveBeenCalledWith('file-5');

    fireEvent.click(screen.getByTestId('media-analysis-refresh'));
    await waitFor(() => {
      expect(analyze).toHaveBeenLastCalledWith('file-5', { force: true });
    });
  });
});
