import { Provider } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudioOverviewsClient } from '../api';
import type { AudioOverview } from '../types';
import AudioOverviewCreateDialog from '../AudioOverviewCreateDialog';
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
    length: 'medium',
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

function renderDialog(
  client: AudioOverviewsClient,
  props: Partial<React.ComponentProps<typeof AudioOverviewCreateDialog>> = {},
) {
  const onOpenChange = jest.fn();
  const onCreated = jest.fn();
  render(
    <Provider>
      <AudioOverviewCreateDialog
        open={true}
        onOpenChange={onOpenChange}
        client={client}
        onCreated={onCreated}
        {...props}
      />
    </Provider>,
  );
  return { onOpenChange, onCreated };
}

describe('AudioOverviewCreateDialog', () => {
  it('creates a pasted overview with the selected style, length and language', async () => {
    const overview = makeOverview({ title: 'My podcast' });
    const client = makeClient({ create: jest.fn().mockResolvedValue(overview) });
    const { onOpenChange, onCreated } = renderDialog(client);

    const submit = screen.getByRole('button', { name: label('create') });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(label('pasteLabel')), {
      target: { value: 'Source material for the podcast.' },
    });
    fireEvent.change(screen.getByLabelText(label('titleLabel')), {
      target: { value: 'My podcast' },
    });
    fireEvent.change(screen.getByLabelText(label('styleLabel')), { target: { value: 'news' } });
    fireEvent.change(screen.getByLabelText(label('lengthLabel')), { target: { value: 'long' } });
    fireEvent.change(screen.getByLabelText(label('languageLabel')), { target: { value: 'hi' } });

    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(client.create).toHaveBeenCalledTimes(1));
    expect(client.create).toHaveBeenCalledWith({
      sourceType: 'paste',
      text: 'Source material for the podcast.',
      title: 'My podcast',
      style: 'news',
      length: 'long',
      language: 'hi',
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(overview));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('switches to a chat source and requires the conversation id', async () => {
    const client = makeClient();
    renderDialog(client);

    fireEvent.click(screen.getByRole('radio', { name: label('sourceChat') }));
    expect(screen.getByLabelText(label('sourceIdChat'))).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: label('create') });
    expect(submit).toBeDisabled();
    expect(screen.getByText(label('requiredSourceId'))).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(label('sourceIdChat')), {
      target: { value: 'conv-42' },
    });
    fireEvent.click(submit);

    await waitFor(() => expect(client.create).toHaveBeenCalledTimes(1));
    expect(client.create).toHaveBeenCalledWith({
      sourceType: 'chat',
      sourceId: 'conv-42',
      style: 'conversational',
      length: 'medium',
      language: 'en',
    });
  });

  it('prefills the source for an embedded project entry point', async () => {
    const client = makeClient();
    renderDialog(client, {
      defaultSourceType: 'project',
      defaultSourceId: 'project-7',
      defaultSourceTitle: 'Launch project',
    });

    expect(screen.getByRole('radio', { name: label('sourceProject') })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByLabelText(label('sourceIdProject'))).toHaveValue('project-7');
    expect(screen.getByText(/Launch project/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: label('create') }));
    await waitFor(() => expect(client.create).toHaveBeenCalledTimes(1));
    expect(client.create).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'project', sourceId: 'project-7' }),
    );
  });

  it('shows the failure and keeps the dialog open when creation fails', async () => {
    const client = makeClient({
      create: jest.fn().mockRejectedValue(new Error('Model unavailable')),
    });
    const { onOpenChange, onCreated } = renderDialog(client);

    fireEvent.change(screen.getByLabelText(label('pasteLabel')), {
      target: { value: 'Some text to summarize.' },
    });
    fireEvent.click(screen.getByRole('button', { name: label('create') }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Model unavailable');
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
