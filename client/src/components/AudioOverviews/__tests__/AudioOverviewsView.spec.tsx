import { Provider } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudioOverviewsClient } from '../api';
import type { AudioOverview } from '../types';
import AudioOverviewsView from '../AudioOverviewsView';
import { AUDIO_OVERVIEW_LABELS } from '../labels';
import strings from '../i18n.json';

jest.setTimeout(30000);

const STRINGS = strings as Record<string, string>;
function label(name: keyof typeof AUDIO_OVERVIEW_LABELS): string {
  return STRINGS[AUDIO_OVERVIEW_LABELS[name]];
}

function makeOverview(overrides: Partial<AudioOverview> = {}): AudioOverview {
  return {
    id: 'overview-1',
    title: 'Launch notes',
    description: 'A quick overview',
    sourceType: 'paste',
    sourceId: null,
    sourceTitle: 'Pasted text',
    style: 'conversational',
    length: 'short',
    language: 'en',
    status: 'ready',
    segments: [
      { speaker: 'host', text: 'Welcome.', startMs: 0, endMs: 1000 },
      { speaker: 'guest', text: 'Thanks.', startMs: 1000, endMs: 2000 },
    ],
    sources: [{ id: 's1', title: 'Pasted text' }],
    transcript: 'Host: Welcome.\nGuest: Thanks.',
    audioMime: 'audio/wav',
    audioSize: 100,
    audioDurationMs: 2000,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    audioUrl: '/api/audio-overviews/overview-1/stream',
    downloadUrl: '/api/audio-overviews/overview-1/download',
    ...overrides,
  };
}

function makeClient(overrides: Partial<AudioOverviewsClient> = {}): AudioOverviewsClient {
  return {
    list: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue(makeOverview()),
    create: jest.fn().mockResolvedValue(makeOverview()),
    remove: jest.fn().mockResolvedValue(undefined),
    regenerate: jest.fn().mockResolvedValue(makeOverview()),
    fetchAudio: jest.fn().mockResolvedValue(new Blob()),
    streamUrl: (id) => `/api/audio-overviews/${id}/stream`,
    downloadUrl: (id) => `/api/audio-overviews/${id}/download`,
    ...overrides,
  };
}

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

beforeAll(() => {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: jest.fn(() => 'blob:overview-1'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
});

afterAll(() => {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: originalCreateObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: originalRevokeObjectURL,
  });
});

function renderView(client: AudioOverviewsClient) {
  render(
    <Provider>
      <AudioOverviewsView client={client} />
    </Provider>,
  );
}

describe('AudioOverviewsView', () => {
  it('shows the empty library and creates an overview from the dialog', async () => {
    const created = makeOverview({ title: 'Fresh overview' });
    const client = makeClient({ create: jest.fn().mockResolvedValue(created) });
    renderView(client);

    expect(await screen.findByText(label('libraryEmptyTitle'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label('createFirst') }));
    fireEvent.change(screen.getByLabelText(label('pasteLabel')), {
      target: { value: 'Text for the first podcast.' },
    });
    fireEvent.click(screen.getByRole('button', { name: label('create') }));

    await waitFor(() => expect(client.create).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('heading', { name: 'Fresh overview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fresh overview/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('loads the library, selects the first overview and removes it after delete', async () => {
    const overview = makeOverview();
    const client = makeClient({ list: jest.fn().mockResolvedValue([overview]) });
    renderView(client);

    expect(await screen.findByRole('heading', { name: 'Launch notes' })).toBeInTheDocument();
    expect(client.fetchAudio).toHaveBeenCalledWith('overview-1');

    fireEvent.click(screen.getByRole('button', { name: label('delete') }));
    fireEvent.click(await screen.findByRole('button', { name: label('confirmDelete') }));

    await waitFor(() => expect(client.remove).toHaveBeenCalledWith('overview-1'));
    expect(await screen.findByText(label('libraryEmptyTitle'))).toBeInTheDocument();
  });

  it('shows a retryable error when the library fails to load', async () => {
    const client = makeClient({
      list: jest
        .fn()
        .mockRejectedValueOnce(new Error('Network down'))
        .mockResolvedValueOnce([makeOverview()]),
    });
    renderView(client);

    expect(await screen.findByText('Network down')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Launch notes' })).toBeInTheDocument();
  });
});
