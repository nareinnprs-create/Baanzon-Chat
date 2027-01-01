import { Provider, createStore } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { act, renderHook } from '@testing-library/react';
import { chatFirstRoleAtom, chatFirstSlashStateAtom, roleOnboardingDismissedAtom } from '../state';
import useChatFirstSlash, { buildAgentRunPath, safeClientPath } from '../useChatFirstSlash';
import { voiceRealtimeOpenAtom } from '~/components/Voice/atoms';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'test-token' }),
}));

function wrapper(store: ReturnType<typeof createStore>) {
  return ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter>
      <Provider store={store}>{children}</Provider>
    </MemoryRouter>
  );
}

const okResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  json: async () => payload,
});

const errorResponse = (payload: unknown, status = 403) => ({
  ok: false,
  status,
  json: async () => payload,
});

describe('useChatFirstSlash', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
    mockNavigate.mockReset();
    document.documentElement.removeAttribute('data-low-data');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    document.documentElement.removeAttribute('data-low-data');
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
    global.fetch = jest.fn(async () => okResponse(payload)) as unknown as typeof fetch;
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

  it('executes /role locally without a server call', async () => {
    const store = createStore();
    global.fetch = jest.fn() as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/role student');
    });
    expect(outcome).toEqual({ handled: true });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(store.get(chatFirstRoleAtom)).toBe('student');
    expect(store.get(roleOnboardingDismissedAtom)).toBe(true);
    expect(store.get(chatFirstSlashStateAtom).new).toMatchObject({
      status: 'done',
      toolId: 'role',
      result: {
        ok: true,
        toolId: 'role',
        title: 'Role switched',
        summary: 'Switched role to student.',
        data: { role: 'student' },
        url: '/tools',
      },
    });
  });

  it('rejects an unknown role locally and leaves the active role untouched', async () => {
    const store = createStore();
    global.fetch = jest.fn() as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/role astronaut');
    });
    expect(outcome).toEqual({ handled: true });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(store.get(chatFirstRoleAtom)).toBeNull();
    expect(store.get(chatFirstSlashStateAtom).new).toMatchObject({
      status: 'done',
      toolId: 'role',
      result: { ok: false, code: 'VALIDATION' },
    });
  });

  it('handles /offline, /low-data and /clear-cache locally', async () => {
    const store = createStore();
    global.fetch = jest.fn() as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });

    localStorage.setItem('baanzon.offlineCache.v1:tasks', '{}');
    localStorage.setItem('baanzon.offline.notes', '{}');
    localStorage.setItem('unrelated.key', 'keep');

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/low-data on');
    });
    expect(outcome).toEqual({ handled: true });
    expect(localStorage.getItem('baanzon.lowDataMode')).toBe('1');
    expect(document.documentElement.getAttribute('data-low-data')).toBe('true');
    expect(store.get(chatFirstSlashStateAtom).new).toMatchObject({
      toolId: 'offline',
      result: { ok: true, data: { lowData: true } },
    });

    await act(async () => {
      await result.current.execute('/offline');
    });
    expect(store.get(chatFirstSlashStateAtom).new?.result?.data).toMatchObject({
      online: true,
      lowData: true,
    });

    await act(async () => {
      await result.current.execute('/clear-cache');
    });
    expect(store.get(chatFirstSlashStateAtom).new?.result).toMatchObject({
      ok: true,
      toolId: 'offline',
      data: { cleared: 2 },
    });
    expect(localStorage.getItem('baanzon.offlineCache.v1:tasks')).toBeNull();
    expect(localStorage.getItem('baanzon.offline.notes')).toBeNull();
    expect(localStorage.getItem('unrelated.key')).toBe('keep');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('clears CacheStorage caches and IndexedDB offline databases on /clear-cache', async () => {
    const store = createStore();
    global.fetch = jest.fn() as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), {
      wrapper: wrapper(store),
    });

    const cacheNames = new Set(['workbox-precache-v2']);
    const cacheStorage = {
      keys: jest.fn(async () => Array.from(cacheNames)),
      delete: jest.fn(async (name: string) => cacheNames.delete(name)),
    };
    const deletedDatabases: string[] = [];
    const factory = {
      databases: jest.fn(async () => [{ name: 'baanzon-offline' }]),
      deleteDatabase: jest.fn((name: string) => {
        deletedDatabases.push(name);
        const request: { onsuccess?: () => void } = {};
        queueMicrotask(() => request.onsuccess?.());
        return request;
      }),
    };
    const originalCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');
    const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'caches', { configurable: true, value: cacheStorage });
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
    try {
      localStorage.setItem('baanzon.offlineCache.v1:tasks', '{}');

      await act(async () => {
        await result.current.execute('/clear-cache');
      });

      expect(cacheStorage.delete).toHaveBeenCalledWith('workbox-precache-v2');
      expect(deletedDatabases).toEqual(['baanzon-offline']);
      expect(localStorage.getItem('baanzon.offlineCache.v1:tasks')).toBeNull();
      expect(store.get(chatFirstSlashStateAtom).new?.result).toMatchObject({
        ok: true,
        toolId: 'offline',
        data: {
          cleared: 3,
          localStorageKeys: ['baanzon.offlineCache.v1:tasks'],
          cacheNames: ['workbox-precache-v2'],
          indexedDbNames: ['baanzon-offline'],
        },
      });
    } finally {
      if (originalCaches) {
        Object.defineProperty(globalThis, 'caches', originalCaches);
      } else {
        delete (globalThis as { caches?: unknown }).caches;
      }
      if (originalIndexedDb) {
        Object.defineProperty(globalThis, 'indexedDB', originalIndexedDb);
      } else {
        delete (globalThis as { indexedDB?: unknown }).indexedDB;
      }
    }
  });

  it('runs multi-step workflows sequentially and renders every step', async () => {
    const store = createStore();
    const calls: Array<{ command: string; prompt: string }> = [];
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      calls.push({ command: body.command, prompt: body.prompt });
      return okResponse({
        ok: true,
        toolId: body.command === 'study' ? 'study' : 'tasks',
        toolName: body.command === 'study' ? 'study_create_set' : 'task_create',
        title: body.command === 'study' ? 'Study set' : 'Task created',
        summary: `Ran ${body.command}`,
        data: body.command === 'study' ? { setId: 'set-1' } : { taskId: 'task-1' },
      });
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('convo-1'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/study Photosynthesis && /task Revise');
    });
    expect(outcome).toEqual({ handled: true });
    expect(calls).toEqual([
      { command: 'study', prompt: 'Photosynthesis' },
      { command: 'task', prompt: 'Revise' },
    ]);
    const state = store.get(chatFirstSlashStateAtom)['convo-1'];
    expect(state?.status).toBe('done');
    expect(state?.steps).toHaveLength(2);
    expect(state?.steps?.map((step) => step.result?.toolId)).toEqual(['study', 'tasks']);
    expect(state?.result?.toolId).toBe('study');
  });

  it('pauses multi-step workflows on pending approval and resumes after approve', async () => {
    const store = createStore();
    const bodies: Array<Record<string, unknown>> = [];
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      bodies.push(body);
      if (body.command === 'upi-verify') {
        if (body.approved !== true) {
          return okResponse({
            ok: true,
            toolId: 'payments',
            toolName: 'payments_actions',
            title: 'Payments',
            summary: 'Payment verification needs approval.',
            pendingApproval: true,
            approvalToken: 'approval-token-1',
            approvalExpiresAt: 4_102_444_800_000,
            approval: {
              category: 'payment',
              requiresApproval: true,
              allowedDecisions: ['approve', 'reject'],
              labelKey: 'com_ui_approval_category_payment',
              fallbackLabel: 'Payment action',
              reason: 'Payment verification needs approval.',
            },
          });
        }
        return okResponse({
          ok: true,
          toolId: 'payments',
          toolName: 'payments_actions',
          title: 'Payment verified',
          summary: 'Payment verified.',
          data: { transactionId: 'txn-1' },
        });
      }
      return okResponse({
        ok: true,
        toolId: 'tasks',
        toolName: 'task_create',
        title: 'Task created',
        summary: 'Created task.',
        data: { taskId: 'task-1' },
      });
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('convo-1'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/upi-verify txn-1 && /task Receipt');
    });
    expect(outcome).toEqual({ handled: true });
    expect(bodies).toHaveLength(1);
    let state = store.get(chatFirstSlashStateAtom)['convo-1'];
    expect(state?.status).toBe('awaiting_approval');
    expect(state?.steps).toHaveLength(1);
    expect(state?.steps?.[0].result?.pendingApproval).toBe(true);
    expect(state?.approvalRequest).toEqual({
      command: 'upi-verify',
      prompt: 'txn-1',
      approvalToken: 'approval-token-1',
      approvalExpiresAt: 4_102_444_800_000,
    });
    expect(state?.remainingCommands).toEqual(['/task Receipt']);

    await act(async () => {
      await result.current.approve();
    });
    expect(bodies[1]).toMatchObject({
      command: 'upi-verify',
      prompt: 'txn-1',
      approved: true,
      approvalToken: 'approval-token-1',
    });
    expect(bodies[2]).toMatchObject({ command: 'task', prompt: 'Receipt' });
    state = store.get(chatFirstSlashStateAtom)['convo-1'];
    expect(state?.status).toBe('done');
    expect(state?.steps).toHaveLength(2);
    expect(state?.steps?.[0].result?.title).toBe('Payment verified');
    expect(state?.steps?.[1].result?.toolId).toBe('tasks');
  });

  it('exposes approve and reject for a single pending action', async () => {
    const store = createStore();
    const bodies: Array<Record<string, unknown>> = [];
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      bodies.push(body);
      if (body.approved !== true) {
        return okResponse({
          ok: true,
          toolId: 'share',
          toolName: 'share_actions',
          title: 'Share',
          summary: 'Sharing needs approval.',
          pendingApproval: true,
          approvalToken: 'share-approval-token',
          approvalExpiresAt: '2099-01-01T00:00:00.000Z',
          approval: {
            category: 'share',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject'],
            labelKey: 'com_ui_approval_category_share',
            fallbackLabel: 'Share action',
            reason: 'Sharing needs approval.',
          },
        });
      }
      return okResponse({
        ok: true,
        toolId: 'share',
        toolName: 'share_actions',
        title: 'Share link created',
        summary: 'Created a share link.',
        data: { shareId: 'share-1' },
      });
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('convo-1'), {
      wrapper: wrapper(store),
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.execute('/share');
    });
    expect(outcome).toEqual({ handled: true });
    expect(store.get(chatFirstSlashStateAtom)['convo-1']?.status).toBe('awaiting_approval');

    await act(async () => {
      await result.current.approve();
    });
    expect(bodies[1]).toMatchObject({
      command: 'share',
      prompt: '',
      approved: true,
      approvalToken: 'share-approval-token',
    });
    expect(store.get(chatFirstSlashStateAtom)['convo-1']).toMatchObject({
      status: 'done',
      toolId: 'share',
      result: { title: 'Share link created', data: { shareId: 'share-1' } },
    });

    await act(async () => {
      await result.current.execute('/share');
    });
    expect(store.get(chatFirstSlashStateAtom)['convo-1']?.status).toBe('awaiting_approval');
    act(() => {
      result.current.reject();
    });
    expect(store.get(chatFirstSlashStateAtom)['convo-1']).toBeNull();
  });

  it('clears the pending approval and surfaces invalid/expired token errors', async () => {
    const store = createStore();
    let call = 0;
    global.fetch = jest.fn(async () => {
      call += 1;
      if (call === 1) {
        return okResponse({
          ok: true,
          toolId: 'share',
          toolName: 'share_actions',
          title: 'Share',
          summary: 'Sharing needs approval.',
          pendingApproval: true,
          approvalToken: 'expired-token',
          approvalExpiresAt: 1,
          approval: {
            category: 'share',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject'],
            labelKey: 'com_ui_approval_category_share',
            fallbackLabel: 'Share action',
            reason: 'Sharing needs approval.',
          },
        });
      }
      if (call === 2) {
        return errorResponse({
          ok: false,
          toolId: 'share',
          code: 'APPROVAL_EXPIRED',
          error: 'Approval token has expired. Request approval again.',
        });
      }
      if (call === 3) {
        return okResponse({
          ok: true,
          toolId: 'share',
          toolName: 'share_actions',
          title: 'Share',
          summary: 'Sharing needs approval.',
          pendingApproval: true,
          approvalToken: 'bad-token',
          approval: {
            category: 'share',
            requiresApproval: true,
            allowedDecisions: ['approve', 'reject'],
            labelKey: 'com_ui_approval_category_share',
            fallbackLabel: 'Share action',
            reason: 'Sharing needs approval.',
          },
        });
      }
      return errorResponse({ ok: false, toolId: 'share', code: 'APPROVAL_INVALID' });
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('convo-1'), {
      wrapper: wrapper(store),
    });

    await act(async () => {
      await result.current.execute('/share');
    });
    expect(store.get(chatFirstSlashStateAtom)['convo-1']?.status).toBe('awaiting_approval');

    await act(async () => {
      await result.current.approve();
    });
    let state = store.get(chatFirstSlashStateAtom)['convo-1'];
    expect(state?.status).toBe('done');
    expect(state?.approvalRequest).toBeUndefined();
    expect(state?.result).toMatchObject({
      ok: false,
      code: 'APPROVAL_EXPIRED',
      title: 'Approval expired',
      summary: 'Approval token has expired. Request approval again.',
    });

    await act(async () => {
      await result.current.execute('/share');
    });
    await act(async () => {
      await result.current.approve();
    });
    state = store.get(chatFirstSlashStateAtom)['convo-1'];
    expect(state?.status).toBe('done');
    expect(state?.approvalRequest).toBeUndefined();
    expect(state?.result).toMatchObject({
      ok: false,
      code: 'APPROVAL_INVALID',
      title: 'Approval invalid',
      summary: 'Approval could not be verified. Run the command again to request new approval.',
    });
  });

  it('applies server clientActions and delegates host-handled actions', async () => {
    const store = createStore();
    const onClientAction = jest.fn((action: { type: string }) => action.type === 'attachFile');
    const payloads = [
      {
        ok: true,
        toolId: 'role',
        title: 'Role switched',
        summary: 'Switched role to medical.',
        clientAction: { type: 'setRole', role: 'medical' },
      },
      {
        ok: true,
        toolId: 'agents',
        title: 'Agent run',
        summary: 'Opening agent.',
        url: '/c/new?agent_id=agent-7',
        clientAction: { type: 'runAgent', agentId: 'agent-7' },
      },
      {
        ok: true,
        toolId: 'voice',
        title: 'Voice',
        summary: 'Opening voice.',
        clientAction: { type: 'openVoice' },
      },
      {
        ok: true,
        toolId: 'files',
        title: 'File',
        summary: 'Attaching file.',
        clientAction: { type: 'attachFile', fileId: 'file-1' },
      },
    ];
    global.fetch = jest.fn(async () => okResponse(payloads.shift())) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new', { onClientAction }), {
      wrapper: wrapper(store),
    });

    await act(async () => {
      await result.current.execute('/today');
    });
    expect(store.get(chatFirstRoleAtom)).toBe('medical');
    expect(store.get(roleOnboardingDismissedAtom)).toBe(true);

    await act(async () => {
      await result.current.execute('/agent run agent-7');
    });
    expect(mockNavigate).toHaveBeenCalledWith('/c/new?agent_id=agent-7');

    await act(async () => {
      await result.current.execute('/call');
    });
    expect(store.get(voiceRealtimeOpenAtom)).toBe(true);

    await act(async () => {
      await result.current.execute('/file-attach file-1');
    });
    expect(onClientAction).toHaveBeenCalledWith(
      { type: 'attachFile', fileId: 'file-1' },
      expect.objectContaining({ toolId: 'files' }),
    );
  });

  it('rejects off-origin client action paths and keeps /mcp same-origin', () => {
    expect(safeClientPath('/mcp?server=demo&connect=oauth')).toBe('/mcp?server=demo&connect=oauth');
    expect(safeClientPath('//evil.example/mcp')).toBeNull();
    expect(safeClientPath('https://evil.example/mcp')).toBeNull();
    expect(safeClientPath('/mcp\\..\\evil')).toBeNull();
    expect(buildAgentRunPath('/c/new?agent_id=a1', 'Quiz me')).toBe(
      '/c/new?agent_id=a1&prompt=Quiz+me&submit=true',
    );
  });

  it('opens MCP OAuth via a safe same-origin path and propagates /agent prompts', async () => {
    const store = createStore();
    const payloads = [
      {
        ok: false,
        toolId: 'mcp',
        code: 'OAUTH_REQUIRED',
        title: 'Connect MCP',
        summary: 'Connect demo.',
        url: '/mcp?server=demo&connect=oauth',
        clientAction: { type: 'open_mcp', url: '/mcp?server=demo&connect=oauth' },
      },
      {
        ok: false,
        toolId: 'mcp',
        code: 'OAUTH_REQUIRED',
        title: 'Connect MCP',
        summary: 'Connect demo.',
        url: 'https://evil.example/steal',
        clientAction: { type: 'open_mcp', url: 'https://evil.example/steal' },
      },
      {
        ok: true,
        toolId: 'agents',
        title: 'Run Agent',
        summary: 'Ready.',
        url: '/c/new?agent_id=agent-9',
        clientAction: { type: 'runAgent', agentId: 'agent-9', prompt: 'Summarize this' },
      },
    ];
    global.fetch = jest.fn(async () => okResponse(payloads.shift())) as unknown as typeof fetch;
    const { result } = renderHook(() => useChatFirstSlash('new'), { wrapper: wrapper(store) });

    await act(async () => {
      await result.current.execute('/mcp demo');
    });
    expect(mockNavigate).toHaveBeenLastCalledWith('/mcp?server=demo&connect=oauth');

    await act(async () => {
      await result.current.execute('/mcp demo');
    });
    expect(mockNavigate).toHaveBeenLastCalledWith('/mcp');

    await act(async () => {
      await result.current.execute('/agent agent-9 Summarize this');
    });
    expect(mockNavigate).toHaveBeenLastCalledWith(
      '/c/new?agent_id=agent-9&prompt=Summarize+this&submit=true',
      { state: { prompt: 'Summarize this', submit: true } },
    );
  });
});
