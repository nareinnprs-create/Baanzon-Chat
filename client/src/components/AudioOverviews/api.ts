import type {
  AudioOverview,
  CreateAudioOverviewInput,
  RegenerateAudioOverviewInput,
} from './types';
import { voiceFetch } from '~/components/Voice/authFetch';

const BASE = '/api/audio-overviews';

export interface AudioOverviewsClient {
  list(): Promise<AudioOverview[]>;
  get(id: string): Promise<AudioOverview>;
  create(input: CreateAudioOverviewInput): Promise<AudioOverview>;
  remove(id: string): Promise<void>;
  regenerate(id: string, input?: RegenerateAudioOverviewInput): Promise<AudioOverview>;
  fetchAudio(id: string): Promise<Blob>;
  streamUrl(id: string): string;
  downloadUrl(id: string): string;
}

async function readError(response: Response, fallback: string): Promise<Error> {
  try {
    const data = (await response.json()) as { error?: unknown; message?: unknown };
    let message = fallback;
    if (typeof data?.error === 'string') {
      message = data.error;
    } else if (typeof data?.message === 'string') {
      message = data.message;
    }
    return new Error(message);
  } catch {
    return new Error(fallback);
  }
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    throw await readError(response, fallback);
  }
  return (await response.json()) as T;
}

/**
 * HTTP adapter for the Audio Overviews API. Auth goes through the same
 * refresh-on-401 fetch the voice surfaces use, because audio streaming and
 * download are authenticated requests rather than public URLs.
 */
export function createAudioOverviewsClient(
  options: {
    token?: string | null;
  } = {},
): AudioOverviewsClient {
  const token = options.token ?? null;
  const request = (url: string, init: RequestInit = {}) => voiceFetch(url, init, token);
  const jsonHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };

  return {
    list: async () => {
      const response = await request(BASE, { headers: { Accept: 'application/json' } });
      const data = await readJson<{ overviews?: AudioOverview[] } | AudioOverview[]>(
        response,
        'Failed to load audio overviews',
      );
      return Array.isArray(data) ? data : (data.overviews ?? []);
    },
    get: async (id) => {
      const response = await request(`${BASE}/${encodeURIComponent(id)}`, {
        headers: { Accept: 'application/json' },
      });
      return readJson<AudioOverview>(response, 'Failed to load audio overview');
    },
    create: async (input) => {
      const response = await request(BASE, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(input),
      });
      return readJson<AudioOverview>(response, 'Failed to create audio overview');
    },
    remove: async (id) => {
      const response = await request(`${BASE}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw await readError(response, 'Failed to delete audio overview');
      }
    },
    regenerate: async (id, input = {}) => {
      const response = await request(`${BASE}/${encodeURIComponent(id)}/regenerate`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(input),
      });
      return readJson<AudioOverview>(response, 'Failed to regenerate audio overview');
    },
    fetchAudio: async (id) => {
      const response = await request(`${BASE}/${encodeURIComponent(id)}/stream`, {
        headers: { Accept: 'audio/*' },
      });
      if (!response.ok) {
        throw await readError(response, 'Failed to load audio');
      }
      return response.blob();
    },
    streamUrl: (id) => `${BASE}/${encodeURIComponent(id)}/stream`,
    downloadUrl: (id) => `${BASE}/${encodeURIComponent(id)}/download`,
  };
}
