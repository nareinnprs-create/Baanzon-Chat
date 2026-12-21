import type { Response } from 'express';
import type {
  AudioOverviewAudio,
  AudioOverviewCreateRecord,
  AudioOverviewDoc,
  AudioOverviewHandlersDeps,
  AudioOverviewUpdateRecord,
} from './types';
import type { ServerRequest } from '~/types/http';
import { createAudioOverviewHandlers } from './handlers';

const USER_ID = '507f1f77bcf86cd799439011';

interface MockResponse {
  statusCode: number;
  body?: Record<string, unknown>;
  headers: Record<string, string>;
  ended?: Buffer;
  endedCalls: number;
  res: Response;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    statusCode: 200,
    body: undefined,
    headers: {},
    ended: undefined,
    endedCalls: 0,
    res: undefined as unknown as Response,
  };
  const res = {
    status(value: number) {
      state.statusCode = value;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    end(value?: Buffer) {
      state.ended = value;
      state.endedCalls += 1;
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function mockRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: USER_ID },
    params: {},
    query: {},
    body: {},
    headers: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function createStore(overrides: Partial<AudioOverviewHandlersDeps> = {}) {
  const records = new Map<string, AudioOverviewDoc & { audio?: Buffer }>();
  let sequence = 0;

  const deps: AudioOverviewHandlersDeps = {
    listAudioOverviews: jest.fn(async (userId: string) =>
      Array.from(records.values())
        .filter((record) => String(record._id).startsWith('') && userId === USER_ID)
        .map((record) => ({ ...record, sourceText: undefined })),
    ),
    getAudioOverview: jest.fn(async (userId: string, id: string) => {
      if (userId !== USER_ID) {
        return null;
      }
      return records.get(id) ?? null;
    }),
    getAudioOverviewAudio: jest.fn(async (userId: string, id: string) => {
      if (userId !== USER_ID) {
        return null;
      }
      const record = records.get(id);
      if (!record?.audio) {
        return null;
      }
      return {
        buffer: record.audio,
        mime: record.audioMime,
        title: record.title,
      } satisfies AudioOverviewAudio;
    }),
    createAudioOverview: jest.fn(async (input: AudioOverviewCreateRecord) => {
      sequence += 1;
      const id = `overview-${sequence}`;
      const record: AudioOverviewDoc & { audio?: Buffer } = {
        ...input,
        _id: id,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      };
      records.set(id, record);
      return record;
    }),
    updateAudioOverview: jest.fn(
      async (userId: string, id: string, patch: AudioOverviewUpdateRecord) => {
        if (userId !== USER_ID) {
          return null;
        }
        const existing = records.get(id);
        if (!existing) {
          return null;
        }
        const updated = {
          ...existing,
          ...patch,
          updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        } as AudioOverviewDoc & { audio?: Buffer };
        records.set(id, updated);
        return updated;
      },
    ),
    deleteAudioOverview: jest.fn(async (userId: string, id: string) => {
      if (userId !== USER_ID) {
        return false;
      }
      return records.delete(id);
    }),
    silentFallback: true,
    ...overrides,
  };

  return { deps, records, handlers: createAudioOverviewHandlers(deps) };
}

const PASTE_BODY = {
  sourceType: 'paste',
  title: 'Launch notes',
  text: 'We launched the new audio feature today. Early users love the transcript. The team will keep improving voices next month.',
  style: 'conversational',
  length: 'short',
  language: 'en',
};

describe('createAudioOverviewHandlers', () => {
  it('requires authentication on every route', async () => {
    const { handlers } = createStore();
    for (const handler of [
      handlers.list,
      handlers.get,
      handlers.create,
      handlers.remove,
      handlers.regenerate,
      handlers.stream,
      handlers.download,
    ]) {
      const res = mockResponse();
      await handler(mockRequest({ user: undefined }), res.res);
      expect(res.statusCode).toBe(401);
    }
  });

  it('creates, lists, gets and deletes a pasted overview', async () => {
    const { handlers, deps, records } = createStore();
    const createRes = mockResponse();
    await handlers.create(mockRequest({ body: PASTE_BODY }), createRes.res);

    expect(createRes.statusCode).toBe(201);
    const created = createRes.body as Record<string, unknown>;
    expect(created.id).toBe('overview-1');
    expect(created.title).toBe('Launch notes');
    expect(created.sourceType).toBe('paste');
    expect(created.status).toBe('ready');
    expect(created.audioUrl).toBe('/api/audio-overviews/overview-1/stream');
    expect(created.downloadUrl).toBe('/api/audio-overviews/overview-1/download');
    expect(Array.isArray(created.segments)).toBe(true);
    expect((created.segments as unknown[]).length).toBeGreaterThanOrEqual(4);
    expect(Array.isArray(created.sources)).toBe(true);
    expect((created.sources as Array<{ id: string }>)[0].id).toBe('s1');
    expect(created.audioEngine).toBe('silent');
    expect(created.scriptEngine).toBe('template');

    const stored = records.get('overview-1');
    expect(stored?.audio).toBeInstanceOf(Buffer);
    expect(stored?.audioSize).toBeGreaterThan(44);
    expect(stored?.sourceText).toContain('launched the new audio feature');
    expect(deps.createAudioOverview).toHaveBeenCalledTimes(1);

    const listRes = mockResponse();
    await handlers.list(mockRequest(), listRes.res);
    expect(listRes.statusCode).toBe(200);
    expect((listRes.body?.overviews as unknown[]).length).toBe(1);

    const getRes = mockResponse();
    await handlers.get(mockRequest({ params: { overviewId: 'overview-1' } }), getRes.res);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body?.id).toBe('overview-1');

    const deleteRes = mockResponse();
    await handlers.remove(mockRequest({ params: { overviewId: 'overview-1' } }), deleteRes.res);
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.body).toEqual({ deleted: true });

    const missingRes = mockResponse();
    await handlers.get(mockRequest({ params: { overviewId: 'overview-1' } }), missingRes.res);
    expect(missingRes.statusCode).toBe(404);
  });

  it('validates create input', async () => {
    const { handlers } = createStore();
    const cases: Array<Record<string, unknown>> = [
      { ...PASTE_BODY, sourceType: 'unknown' },
      { ...PASTE_BODY, text: '   ' },
      { ...PASTE_BODY, style: 'opera' },
      { ...PASTE_BODY, length: 'epic' },
      { ...PASTE_BODY, language: 'ru' },
      { sourceType: 'chat', style: 'conversational' },
    ];
    for (const body of cases) {
      const res = mockResponse();
      await handlers.create(mockRequest({ body }), res.res);
      expect(res.statusCode).toBe(400);
    }
  });

  it('resolves chat sources through the injected loader', async () => {
    const resolveConversation = jest.fn().mockResolvedValue({
      title: 'Planning chat',
      documents: [
        { title: 'User', text: 'Let us plan the podcast feature for next week.' },
        { title: 'Assistant', text: 'We should include transcripts and source citations.' },
      ],
    });
    const { handlers, deps } = createStore({ resolveConversation });
    const res = mockResponse();
    await handlers.create(
      mockRequest({
        body: {
          sourceType: 'chat',
          sourceId: 'conv-123',
          style: 'educational',
          length: 'medium',
          language: 'en',
        },
      }),
      res.res,
    );

    expect(res.statusCode).toBe(201);
    expect(resolveConversation).toHaveBeenCalledWith(USER_ID, 'conv-123');
    expect((res.body as Record<string, unknown>).sourceTitle).toBe('Planning chat');
    expect(deps.createAudioOverview).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'chat', sourceId: 'conv-123' }),
    );
  });

  it('returns 404 when the source is missing and 503 when resolution is unwired', async () => {
    const missing = createStore({
      resolveProject: jest.fn().mockResolvedValue(null),
    });
    const missingRes = mockResponse();
    await missing.handlers.create(
      mockRequest({ body: { sourceType: 'project', sourceId: 'p1' } }),
      missingRes.res,
    );
    expect(missingRes.statusCode).toBe(404);

    const unwired = createStore();
    const unwiredRes = mockResponse();
    await unwired.handlers.create(
      mockRequest({ body: { sourceType: 'knowledge', sourceId: 'k1' } }),
      unwiredRes.res,
    );
    expect(unwiredRes.statusCode).toBe(503);
  });

  it('uses the LLM script when the model returns valid JSON', async () => {
    const llm = {
      complete: jest.fn().mockResolvedValue(
        JSON.stringify({
          title: 'Model title',
          description: 'Model description',
          segments: [
            { speaker: 'host', text: 'Host opening line.', citations: ['s1'] },
            { speaker: 'guest', text: 'Guest reply line.', citations: ['s1'] },
          ],
        }),
      ),
    };
    const { handlers } = createStore({ llm });
    const res = mockResponse();
    await handlers.create(mockRequest({ body: PASTE_BODY }), res.res);
    expect(res.statusCode).toBe(201);
    expect(res.body?.title).toBe('Model title');
    expect(res.body?.scriptEngine).toBe('llm');
    expect(llm.complete).toHaveBeenCalledTimes(1);
  });

  it('regenerates from the stored source with new options', async () => {
    const { handlers } = createStore();
    const createRes = mockResponse();
    await handlers.create(mockRequest({ body: PASTE_BODY }), createRes.res);
    const created = createRes.body as Record<string, unknown>;

    const regenRes = mockResponse();
    await handlers.regenerate(
      mockRequest({
        params: { overviewId: created.id },
        body: { style: 'news', length: 'long', language: 'es', title: 'Updated title' },
      }),
      regenRes.res,
    );
    expect(regenRes.statusCode).toBe(200);
    expect(regenRes.body?.title).toBe('Updated title');
    expect(regenRes.body?.style).toBe('news');
    expect(regenRes.body?.length).toBe('long');
    expect(regenRes.body?.language).toBe('es');
    expect((regenRes.body?.segments as Array<{ text: string }>)[0].text).toContain('Updated title');
  });

  it('streams with range support and downloads with a filename', async () => {
    const { handlers } = createStore();
    const createRes = mockResponse();
    await handlers.create(mockRequest({ body: PASTE_BODY }), createRes.res);
    const id = (createRes.body as Record<string, unknown>).id as string;

    const fullRes = mockResponse();
    await handlers.stream(mockRequest({ params: { overviewId: id } }), fullRes.res);
    expect(fullRes.statusCode).toBe(200);
    expect(fullRes.headers['content-type']).toBe('audio/wav');
    expect(fullRes.headers['accept-ranges']).toBe('bytes');
    expect(fullRes.ended?.length).toBeGreaterThan(44);

    const rangeRes = mockResponse();
    await handlers.stream(
      mockRequest({ params: { overviewId: id }, headers: { range: 'bytes=0-99' } }),
      rangeRes.res,
    );
    expect(rangeRes.statusCode).toBe(206);
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    expect(rangeRes.ended?.length).toBe(100);

    const suffixRes = mockResponse();
    await handlers.stream(
      mockRequest({ params: { overviewId: id }, headers: { range: 'bytes=-10' } }),
      suffixRes.res,
    );
    expect(suffixRes.statusCode).toBe(206);
    expect(suffixRes.ended?.length).toBe(10);

    const invalidRes = mockResponse();
    await handlers.stream(
      mockRequest({ params: { overviewId: id }, headers: { range: 'bytes=999999-' } }),
      invalidRes.res,
    );
    expect(invalidRes.statusCode).toBe(416);

    const downloadRes = mockResponse();
    await handlers.download(mockRequest({ params: { overviewId: id } }), downloadRes.res);
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers['content-disposition']).toBe(
      'attachment; filename="Launch-notes.wav"',
    );
  });

  it('returns 502 when synthesis fails and silent fallback is disabled', async () => {
    const synthesize = jest.fn().mockRejectedValue(new Error('TTS unavailable'));
    const { handlers } = createStore({ synthesize, silentFallback: false });
    const res = mockResponse();
    await handlers.create(mockRequest({ body: PASTE_BODY }), res.res);
    expect(res.statusCode).toBe(502);
  });
});
