import { Provider } from 'jotai';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AudioOverviewsClient } from '../api';
import type { AudioOverview } from '../types';
import AudioOverviewPlayer from '../AudioOverviewPlayer';
import { AUDIO_OVERVIEW_LABELS } from '../labels';
import { getActiveSegmentIndex } from '../sync';
import strings from '../i18n.json';

jest.setTimeout(30000);

const STRINGS = strings as Record<string, string>;
function label(name: keyof typeof AUDIO_OVERVIEW_LABELS): string {
  return STRINGS[AUDIO_OVERVIEW_LABELS[name]];
}

function makeOverview(overrides: Partial<AudioOverview> = {}): AudioOverview {
  return {
    id: 'overview-1',
    title: 'Quarterly recap',
    description: 'What happened this quarter.',
    sourceType: 'chat',
    sourceId: 'conv-1',
    sourceTitle: 'Planning chat',
    style: 'conversational',
    length: 'short',
    language: 'en',
    status: 'ready',
    segments: [
      { speaker: 'host', text: 'First segment text.', startMs: 0, endMs: 4000, citations: ['s1'] },
      { speaker: 'guest', text: 'Second segment text.', startMs: 4000, endMs: 8000 },
      {
        speaker: 'host',
        text: 'Third segment text.',
        startMs: 8000,
        endMs: 12000,
        citations: ['s2'],
      },
    ],
    sources: [
      { id: 's1', title: 'Planning notes', snippet: 'Notes about the quarter.' },
      { id: 's2', title: 'Metrics', url: 'https://example.com/metrics' },
    ],
    transcript: 'Host: First segment text.',
    audioMime: 'audio/wav',
    audioSize: 1024,
    audioDurationMs: 12000,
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
    fetchAudio: jest.fn().mockResolvedValue(new Blob(['audio'], { type: 'audio/wav' })),
    streamUrl: (id) => `/api/audio-overviews/${id}/stream`,
    downloadUrl: (id) => `/api/audio-overviews/${id}/download`,
    ...overrides,
  };
}

const mediaState = {
  paused: true,
  currentTime: 0,
  duration: 12,
  playbackRate: 1,
};
const playMock = jest.fn();
const pauseMock = jest.fn();
let originalDescriptors: Record<string, PropertyDescriptor | undefined> = {};
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

beforeAll(() => {
  const proto = HTMLMediaElement.prototype;
  originalDescriptors = {
    paused: Object.getOwnPropertyDescriptor(proto, 'paused'),
    currentTime: Object.getOwnPropertyDescriptor(proto, 'currentTime'),
    duration: Object.getOwnPropertyDescriptor(proto, 'duration'),
    playbackRate: Object.getOwnPropertyDescriptor(proto, 'playbackRate'),
    play: Object.getOwnPropertyDescriptor(proto, 'play'),
    pause: Object.getOwnPropertyDescriptor(proto, 'pause'),
  };
  Object.defineProperty(proto, 'paused', { configurable: true, get: () => mediaState.paused });
  Object.defineProperty(proto, 'currentTime', {
    configurable: true,
    get: () => mediaState.currentTime,
    set: (value: number) => {
      mediaState.currentTime = value;
    },
  });
  Object.defineProperty(proto, 'duration', { configurable: true, get: () => mediaState.duration });
  Object.defineProperty(proto, 'playbackRate', {
    configurable: true,
    get: () => mediaState.playbackRate,
    set: (value: number) => {
      mediaState.playbackRate = value;
    },
  });
  Object.defineProperty(proto, 'play', {
    configurable: true,
    value: function play(this: HTMLMediaElement) {
      playMock();
      mediaState.paused = false;
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    },
  });
  Object.defineProperty(proto, 'pause', {
    configurable: true,
    value: function pause(this: HTMLMediaElement) {
      pauseMock();
      mediaState.paused = true;
      this.dispatchEvent(new Event('pause'));
    },
  });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: jest.fn(() => 'blob:overview-1'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
});

afterAll(() => {
  const proto = HTMLMediaElement.prototype;
  for (const [key, descriptor] of Object.entries(originalDescriptors)) {
    if (descriptor) {
      Object.defineProperty(proto, key, descriptor);
    }
  }
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: originalCreateObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: originalRevokeObjectURL,
  });
});

beforeEach(() => {
  mediaState.paused = true;
  mediaState.currentTime = 0;
  mediaState.duration = 12;
  mediaState.playbackRate = 1;
  playMock.mockClear();
  pauseMock.mockClear();
});

function renderPlayer(
  overview: AudioOverview = makeOverview(),
  clientOverrides: Partial<AudioOverviewsClient> = {},
) {
  const client = makeClient(clientOverrides);
  const onDeleted = jest.fn();
  const onUpdated = jest.fn();
  render(
    <Provider>
      <AudioOverviewPlayer
        overview={overview}
        client={client}
        onDeleted={onDeleted}
        onUpdated={onUpdated}
      />
    </Provider>,
  );
  return { client, onDeleted, onUpdated };
}

async function waitForAudio(): Promise<HTMLAudioElement> {
  const audio = (await screen.findByTestId('audio-overview-audio')) as HTMLAudioElement;
  await waitFor(() => expect(audio).toHaveAttribute('src', 'blob:overview-1'), {
    timeout: 5000,
  });
  await waitFor(() => expect(screen.getByRole('button', { name: label('play') })).toBeEnabled(), {
    timeout: 5000,
  });
  return audio;
}

describe('AudioOverviewPlayer', () => {
  it('renders metadata, transcript, citations and sources after loading audio', async () => {
    const { client } = renderPlayer();
    await waitForAudio();

    expect(screen.getByRole('heading', { name: 'Quarterly recap' })).toBeInTheDocument();
    expect(screen.getByText(label('transcriptHeading'))).toBeInTheDocument();
    expect(screen.getByText('First segment text.')).toBeInTheDocument();
    expect(screen.getAllByText('[1]').length).toBeGreaterThan(0);
    expect(screen.getByText(label('sourcesHeading'))).toBeInTheDocument();
    expect(screen.getByText('Planning notes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Metrics' })).toHaveAttribute(
      'href',
      'https://example.com/metrics',
    );
    expect(client.fetchAudio).toHaveBeenCalledWith('overview-1');
  });

  it('toggles play and pause', async () => {
    renderPlayer();
    await waitForAudio();

    fireEvent.click(screen.getByRole('button', { name: label('play') }));
    await waitFor(() => expect(playMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: label('pause') })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: label('pause') }));
    expect(pauseMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: label('play') })).toBeInTheDocument();
  });

  it('syncs the transcript highlight with playback time and seeks on segment click', async () => {
    renderPlayer();
    const audio = await waitForAudio();

    mediaState.currentTime = 9;
    fireEvent.timeUpdate(audio);
    await waitFor(() =>
      expect(screen.getByTestId('audio-overview-segment-2')).toHaveAttribute(
        'aria-current',
        'true',
      ),
    );
    expect(screen.getByTestId('audio-overview-segment-0')).not.toHaveAttribute('aria-current');

    fireEvent.click(screen.getByTestId('audio-overview-segment-0'));
    expect(mediaState.currentTime).toBe(0);
    await waitFor(() =>
      expect(screen.getByTestId('audio-overview-segment-0')).toHaveAttribute(
        'aria-current',
        'true',
      ),
    );
  });

  it('seeks with the slider and changes playback speed', async () => {
    renderPlayer();
    const audio = await waitForAudio();

    const slider = screen.getByRole('slider', { name: label('seekLabel') });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    await waitFor(() => expect(mediaState.currentTime).toBeGreaterThan(0));

    const speed = screen.getByLabelText(label('speedLabel'));
    fireEvent.change(speed, { target: { value: '1.5' } });
    expect(mediaState.playbackRate).toBe(1.5);
    expect(audio.playbackRate).toBe(1.5);
  });

  it('downloads the audio with a file name', async () => {
    const clicked: Array<{ download: string; href: string }> = [];
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function click(this: HTMLAnchorElement) {
        clicked.push({ download: this.download, href: this.href });
      });
    renderPlayer();
    await waitForAudio();

    fireEvent.click(screen.getByRole('button', { name: label('download') }));
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    expect(clicked[0]).toMatchObject({ download: 'Quarterly recap.wav' });
    clickSpy.mockRestore();
  });

  it('copies the link when the Web Share API is unavailable', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    renderPlayer();
    await waitForAudio();

    fireEvent.click(screen.getByRole('button', { name: label('share') }));
    expect(await screen.findByText(label('shareCopied'))).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(window.location.href);
  });

  it('regenerates and deletes through the client', async () => {
    const updated = makeOverview({
      title: 'Regenerated recap',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const { client, onUpdated, onDeleted } = renderPlayer(makeOverview(), {
      regenerate: jest.fn().mockResolvedValue(updated),
    });
    await waitForAudio();

    fireEvent.click(screen.getByRole('button', { name: label('regenerate') }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(updated));
    expect(client.regenerate).toHaveBeenCalledWith('overview-1', {
      style: 'conversational',
      length: 'short',
      language: 'en',
    });

    fireEvent.click(screen.getByRole('button', { name: label('delete') }));
    const confirm = await screen.findByRole('button', { name: label('confirmDelete') });
    fireEvent.click(confirm);
    await waitFor(() => expect(client.remove).toHaveBeenCalledWith('overview-1'));
    expect(onDeleted).toHaveBeenCalledWith('overview-1');
  });
});

describe('getActiveSegmentIndex', () => {
  const segments = makeOverview().segments;

  it('maps proportional playback time to the active segment', () => {
    expect(getActiveSegmentIndex(segments, 0, 12, 12000)).toBe(0);
    expect(getActiveSegmentIndex(segments, 4, 12, 12000)).toBe(1);
    expect(getActiveSegmentIndex(segments, 9, 12, 12000)).toBe(2);
    expect(getActiveSegmentIndex(segments, 12, 12, 12000)).toBe(2);
    expect(getActiveSegmentIndex([], 1, 12, 12000)).toBe(-1);
  });

  it('keeps sync proportional when the actual audio duration differs', () => {
    expect(getActiveSegmentIndex(segments, 12, 24, 12000)).toBe(1);
  });
});
