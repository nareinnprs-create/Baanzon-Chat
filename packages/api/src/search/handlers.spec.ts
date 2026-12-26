import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import type { SearchStore } from './types';
import { createSearchHandlers } from './handlers';

const USER_ID = '507f1f77bcf86cd7994390aa';

interface MockResponse {
  res: Response;
  statusCode: number;
  body?: Record<string, unknown>;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    res: undefined as unknown as Response,
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function serverRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: USER_ID },
    query: {},
    params: {},
    body: {},
    config: { config: {} },
    ...overrides,
  } as unknown as ServerRequest;
}

function store(overrides: Partial<jest.Mocked<SearchStore>> = {}): jest.Mocked<SearchStore> {
  return {
    searchConversationsByTitle: jest.fn().mockResolvedValue([
      {
        conversationId: 'convo-1',
        title: 'Project kickoff',
        updatedAt: new Date('2026-10-02T10:00:00.000Z'),
      },
    ]),
    searchChatProjectsByTitle: jest.fn().mockResolvedValue([
      {
        id: '507f1f77bcf86cd7994390bb',
        name: 'Project kickoff workspace',
        lastConversationAt: new Date('2026-10-05T10:00:00.000Z'),
      },
    ]),
    searchMemoriesByKeyOrValue: jest.fn().mockResolvedValue([]),
    searchFilesByFilename: jest.fn().mockResolvedValue([]),
    searchArtifactsByTitle: jest.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as jest.Mocked<SearchStore>;
}

function make(overrides: Partial<{ store: SearchStore }> = {}): {
  handlers: ReturnType<typeof createSearchHandlers>;
  deps: { store: jest.Mocked<SearchStore> };
} {
  const deps = { store: store(overrides.store as Partial<jest.Mocked<SearchStore>>) };
  return { handlers: createSearchHandlers({ store: deps.store }), deps };
}

describe('search handlers — GET /api/search/all', () => {
  it('returns 200 with hits from both entities, freshest activity first', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({
      results: [
        {
          type: 'project',
          id: '507f1f77bcf86cd7994390bb',
          title: 'Project kickoff workspace',
          updatedAt: '2026-10-05T10:00:00.000Z',
          href: '/projects/507f1f77bcf86cd7994390bb',
        },
        {
          type: 'conversation',
          id: 'convo-1',
          title: 'Project kickoff',
          updatedAt: '2026-10-02T10:00:00.000Z',
          href: '/c/convo-1',
        },
      ],
    });
    const query = 'kickoff';
    expect(deps.store.searchConversationsByTitle).toHaveBeenCalledWith(USER_ID, query, 10);
    expect(deps.store.searchChatProjectsByTitle).toHaveBeenCalledWith(USER_ID, query, 10);
  });

  it('answers empty results without touching the store for an empty query', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: '   ' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ results: [] });
    expect(deps.store.searchConversationsByTitle).not.toHaveBeenCalled();
    expect(deps.store.searchChatProjectsByTitle).not.toHaveBeenCalled();
    expect(deps.store.searchMemoriesByKeyOrValue).not.toHaveBeenCalled();
  });

  it('rejects a query longer than the wire cap with 400', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'x'.repeat(121) } }), state.res);

    expect(state.statusCode).toBe(400);
    expect(state.body).toEqual({ error: 'Search query too long' });
    expect(deps.store.searchConversationsByTitle).not.toHaveBeenCalled();
    expect(deps.store.searchChatProjectsByTitle).not.toHaveBeenCalled();
  });

  it('accepts a query at exactly the wire cap', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'x'.repeat(120) } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(deps.store.searchConversationsByTitle).toHaveBeenCalled();
  });

  it('clamps an oversized `limit` to the protocol cap for both entities', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff', limit: '500' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(deps.store.searchConversationsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 20);
    expect(deps.store.searchChatProjectsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 20);
  });

  it('falls back to the config-lever default when `limit` is not a positive number', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();
    const req = serverRequest({
      query: { q: 'kickoff', limit: 'abc' },
      config: { config: { crossEntitySearch: { limit: 7 } } },
    });

    await handlers.searchAll(req, state.res);

    expect(state.statusCode).toBe(200);
    expect(deps.store.searchConversationsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 7);
    expect(deps.store.searchChatProjectsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 7);
  });

  it('answers empty results when both entities return nothing', async () => {
    const { handlers } = make({
      store: store({
        searchConversationsByTitle: jest.fn().mockResolvedValue([]),
        searchChatProjectsByTitle: jest.fn().mockResolvedValue([]),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'zzzz' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ results: [] });
  });

  it('degrades a store failure to 500 instead of leaking state', async () => {
    const { handlers } = make({
      store: store({
        searchConversationsByTitle: jest.fn().mockRejectedValue(new Error('store down')),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), state.res);

    expect(state.statusCode).toBe(500);
    expect(state.body).toEqual({ error: 'Error searching' });
  });

  it('merges memory hits with conversations and projects, freshest first', async () => {
    const { handlers, deps } = make({
      store: store({
        searchMemoriesByKeyOrValue: jest.fn().mockResolvedValue([
          {
            id: 'memory-1',
            key: 'favourite_food',
            value: 'masala dosa',
            updatedAt: '2026-10-07T10:00:00.000Z',
          },
        ]),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'dosa' } }), state.res);

    expect(state.statusCode).toBe(200);
    const body = state.body as { results: Array<Record<string, unknown>> };
    expect(body.results[0]).toEqual({
      type: 'memory',
      id: 'memory-1',
      title: 'favourite_food: masala dosa',
      updatedAt: '2026-10-07T10:00:00.000Z',
      href: '/library?tab=memories',
    });
    expect(body.results).toHaveLength(3);
    expect(deps.store.searchMemoriesByKeyOrValue).toHaveBeenCalledWith(USER_ID, 'dosa', 10);
  });

  it('still returns conversation and project hits when the store omits memory search', async () => {
    const legacyStore = {
      searchConversationsByTitle: jest.fn().mockResolvedValue([]),
      searchChatProjectsByTitle: jest.fn().mockResolvedValue([]),
    } as unknown as SearchStore;
    const handlers = createSearchHandlers({ store: legacyStore });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(state.body).toEqual({ results: [] });
  });

  it('merges file and artifact hits with freshest activity first', async () => {
    const { handlers, deps } = make({
      store: store({
        searchFilesByFilename: jest.fn().mockResolvedValue([
          {
            id: 'file-1',
            filename: 'Q3 budget.xlsx',
            conversationId: 'convo-1',
            updatedAt: '2026-10-08T10:00:00.000Z',
          },
          {
            id: 'file-2',
            filename: 'budget-notes.txt',
            conversationId: null,
            updatedAt: '2026-10-04T10:00:00.000Z',
          },
        ]),
        searchArtifactsByTitle: jest.fn().mockResolvedValue([
          {
            id: 'artifact-1',
            title: 'Budget report',
            updatedAt: '2026-10-09T10:00:00.000Z',
          },
        ]),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'budget' } }), state.res);

    expect(state.statusCode).toBe(200);
    const body = state.body as { results: Array<Record<string, unknown>> };
    expect(body.results[0]).toEqual({
      type: 'artifact',
      id: 'artifact-1',
      title: 'Budget report',
      updatedAt: '2026-10-09T10:00:00.000Z',
      href: '/canvas?artifactId=artifact-1',
    });
    expect(body.results.find((hit) => hit.id === 'file-1')).toEqual({
      type: 'file',
      id: 'file-1',
      title: 'Q3 budget.xlsx',
      updatedAt: '2026-10-08T10:00:00.000Z',
      href: '/c/convo-1',
    });
    expect(body.results.find((hit) => hit.id === 'file-2')).toEqual({
      type: 'file',
      id: 'file-2',
      title: 'budget-notes.txt',
      updatedAt: '2026-10-04T10:00:00.000Z',
      href: '/files?fileId=file-2',
    });
    expect(deps.store.searchFilesByFilename).toHaveBeenCalledWith(USER_ID, 'budget', 10);
    expect(deps.store.searchArtifactsByTitle).toHaveBeenCalledWith(USER_ID, 'budget', 10);
  });

  it('degrades a file or artifact search failure to 500', async () => {
    const { handlers } = make({
      store: store({
        searchFilesByFilename: jest.fn().mockRejectedValue(new Error('file store down')),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), state.res);

    expect(state.statusCode).toBe(500);
    expect(state.body).toEqual({ error: 'Error searching' });
  });

  it('degrades a memory search failure to 500', async () => {
    const { handlers } = make({
      store: store({
        searchMemoriesByKeyOrValue: jest.fn().mockRejectedValue(new Error('memory store down')),
      }),
    });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), state.res);

    expect(state.statusCode).toBe(500);
    expect(state.body).toEqual({ error: 'Error searching' });
  });

  it('answers 401 when called without a user (defense in depth; the route carries JWT auth)', async () => {
    const { handlers, deps } = make();
    const state = mockResponse();

    await handlers.searchAll(
      serverRequest({ user: undefined, query: { q: 'kickoff' } }),
      state.res,
    );

    expect(state.statusCode).toBe(401);
    expect(deps.store.searchConversationsByTitle).not.toHaveBeenCalled();
  });

  it('uses the optional full-text conversation path when it returns hits', async () => {
    const searchConversationsFullText = jest.fn().mockResolvedValue([
      {
        conversationId: 'convo-ft',
        title: 'Full-text match',
        updatedAt: '2026-10-10T10:00:00.000Z',
      },
    ]);
    const baseStore = store();
    const handlers = createSearchHandlers({ store: baseStore, searchConversationsFullText });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'match' } }), state.res);

    expect(state.statusCode).toBe(200);
    expect(searchConversationsFullText).toHaveBeenCalledWith(USER_ID, 'match', 10);
    expect(baseStore.searchConversationsByTitle).not.toHaveBeenCalled();
    expect((state.body as { results: Array<Record<string, unknown>> }).results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'conversation',
          id: 'convo-ft',
          title: 'Full-text match',
          href: '/c/convo-ft',
        }),
      ]),
    );
  });

  it('falls back to the bounded regex store when full-text returns null or throws', async () => {
    const nullFullText = jest.fn().mockResolvedValue(null);
    const nullBase = store();
    const nullHandlers = createSearchHandlers({
      store: nullBase,
      searchConversationsFullText: nullFullText,
    });
    const nullState = mockResponse();

    await nullHandlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), nullState.res);
    expect(nullFullText).toHaveBeenCalledWith(USER_ID, 'kickoff', 10);
    expect(nullBase.searchConversationsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 10);
    expect((nullState.body as { results: unknown[] }).results).toHaveLength(2);

    const failingFullText = jest.fn().mockRejectedValue(new Error('meili down'));
    const failBase = store();
    const failHandlers = createSearchHandlers({
      store: failBase,
      searchConversationsFullText: failingFullText,
    });
    const failState = mockResponse();

    await failHandlers.searchAll(serverRequest({ query: { q: 'kickoff' } }), failState.res);
    expect(failState.statusCode).toBe(200);
    expect(failBase.searchConversationsByTitle).toHaveBeenCalledWith(USER_ID, 'kickoff', 10);
    expect((failState.body as { results: unknown[] }).results).toHaveLength(2);
  });

  it('treats an empty full-text result as authoritative (no regex fallback)', async () => {
    const searchConversationsFullText = jest.fn().mockResolvedValue([]);
    const baseStore = store();
    const handlers = createSearchHandlers({ store: baseStore, searchConversationsFullText });
    const state = mockResponse();

    await handlers.searchAll(serverRequest({ query: { q: 'zzzz' } }), state.res);

    expect(searchConversationsFullText).toHaveBeenCalledWith(USER_ID, 'zzzz', 10);
    expect(baseStore.searchConversationsByTitle).not.toHaveBeenCalled();
  });
});
