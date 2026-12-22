import { Provider, createStore } from 'jotai';
import { act, renderHook } from '@testing-library/react';
import useChatFirstSlash from '../useChatFirstSlash';
import { chatFirstSlashStateAtom } from '../state';

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'test-token' }),
}));

function wrapper(store: ReturnType<typeof createStore>) {
  return ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
}

describe('useChatFirstSlash', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('posts a slash command to the execute endpoint and stores the result', async () => {
    const store = createStore();
    const payload = {
      ok: true,
      toolId: 'study',
      toolName: 'study_create_set',
      title: 'Photosynthesis',
      summary: 'Created a study set.',
      data: { setId: 'set-1' },
      url: '/study',
    };
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => payload,
    })) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('convo-1'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/study Photosynthesis');
    });
    expect(outcome).toEqual({ handled: true });
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/chat-first/execute',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        body: JSON.stringify({
          command: 'study',
          prompt: 'Photosynthesis',
          conversationId: 'convo-1',
        }),
      }),
    );
    expect(store.get(chatFirstSlashStateAtom)['convo-1']).toMatchObject({
      status: 'done',
      toolId: 'study',
      result: payload,
    });
  });

  it('ignores natural language and falls back on HTTP failure', async () => {
    const store = createStore();
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });
    let natural;
    await act(async () => {
      natural = await result.current.execute('hello there');
    });
    expect(natural).toEqual({ handled: false });

    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        ok: false,
        toolId: 'image-editor',
        code: 'NOT_CONFIGURED',
        error: 'Image editing is not configured.',
      }),
    })) as unknown as typeof fetch;
    let failed;
    await act(async () => {
      failed = await result.current.execute('/image remove background');
    });
    expect(failed).toEqual({
      handled: false,
      error: 'Image editing is not configured.',
    });
    expect(store.get(chatFirstSlashStateAtom).new).toBeNull();
  });

  it('falls back when the network request throws', async () => {
    const store = createStore();
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });
    let failed;
    await act(async () => {
      failed = await result.current.execute('/task buy milk');
    });
    expect(failed).toEqual({ handled: false });
    expect(store.get(chatFirstSlashStateAtom).new).toBeNull();
  });
});
