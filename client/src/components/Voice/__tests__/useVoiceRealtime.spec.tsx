import { Provider as JotaiProvider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  voiceBargeInAtom,
  voiceErrorAtom,
  voiceErrorCodeAtom,
  voiceModeAtom,
  voicePendingToolApprovalAtom,
  voiceSelectedVoiceAtom,
  voiceStatusAtom,
  voiceToolCallsAtom,
  voiceTranscriptsAtom,
  voiceVoicesAtom,
} from '../atoms';
import useVoiceRealtime from '~/hooks/useVoiceRealtime';
import { ChatContext } from '~/Providers/ChatContext';
import { VOICE_PROTOCOL } from '../types';

const mockToken = { value: 'tok-123' as string | null };

jest.mock('~/hooks/AuthContext', () => ({
  useAuthToken: () => mockToken.value,
}));

class FakePort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage = jest.fn();
}

class FakeWorkletNode {
  static instances: FakeWorkletNode[] = [];
  port = new FakePort();
  connect = jest.fn();
  disconnect = jest.fn();
  constructor(
    public ctx: unknown,
    public name: string,
  ) {
    FakeWorkletNode.instances.push(this);
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = 'running';
  sampleRate: number;
  destination = {};
  audioWorklet = { addModule: jest.fn().mockResolvedValue(undefined) };
  resume = jest.fn(() => Promise.resolve());
  close = jest.fn(() => Promise.resolve());
  analyser = {
    fftSize: 0,
    connect: jest.fn(),
    getFloatTimeDomainData: jest.fn(),
  };

  source = { connect: jest.fn(), disconnect: jest.fn() };
  constructor(options?: { sampleRate?: number }) {
    this.sampleRate = options?.sampleRate ?? 16000;
    FakeAudioContext.instances.push(this);
  }

  createAnalyser = jest.fn(() => this.analyser);
  createMediaStreamSource = jest.fn(() => this.source);
  createBufferSource = jest.fn(() => ({
    buffer: null,
    connect: jest.fn(),
    start: jest.fn(),
    disconnect: jest.fn(),
  }));

  createBuffer = jest.fn(() => ({}));
}

class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.OPEN;
  binaryType = '';
  url: string;
  protocols: unknown;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
  close = jest.fn(() => {
    this.readyState = FakeWebSocket.CLOSED;
  });

  constructor(url: string, protocols?: unknown) {
    this.url = url;
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  parsedSent() {
    return this.sent.map((frame) => JSON.parse(frame) as Record<string, unknown>);
  }

  emit(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  closeFromServer() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
}

function readyFrame(overrides: Record<string, unknown> = {}) {
  return {
    type: 'ready',
    sessionId: 'sess-1',
    protocol: VOICE_PROTOCOL,
    resumed: false,
    lastSeq: 0,
    voices: [],
    mode: 'hands-free',
    captions: true,
    remainingSeconds: 300,
    seq: 1,
    ...overrides,
  };
}

function mockSessionToken(token = 'voice-jwt', ok = true) {
  const fn = jest.fn((url: string) => {
    if (String(url) === '/api/voice/session-token') {
      return Promise.resolve({
        ok,
        status: ok ? 200 : 503,
        json: () =>
          Promise.resolve({
            token,
            expiresIn: 120,
            expiresAt: Date.now() + 120_000,
            protocol: VOICE_PROTOCOL,
          }),
      });
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
  });
  (globalThis as unknown as { fetch: jest.Mock }).fetch = fn;
  return fn;
}

function installAudioFakes() {
  const track = {
    stop: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  };
  const getUserMedia = jest.fn(() => Promise.resolve(stream));
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  (globalThis as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  (globalThis as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = FakeWorkletNode;
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: jest.fn(() => 'blob:worklet'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: jest.fn(),
  });
  return { getUserMedia, track };
}

function renderRealtime(onEnd = jest.fn(), conversationId?: string) {
  const store = createStore();
  const wrapper = ({ children }: { children: ReactNode }) => {
    const tree = <JotaiProvider store={store}>{children}</JotaiProvider>;
    if (conversationId) {
      return (
        <ChatContext.Provider value={{ conversation: { conversationId } } as never}>
          {tree}
        </ChatContext.Provider>
      );
    }
    return tree;
  };
  return { onEnd, store, ...renderHook(() => useVoiceRealtime(onEnd), { wrapper }) };
}

async function waitForSocket(index = 0): Promise<FakeWebSocket> {
  await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(index));
  return FakeWebSocket.instances[index];
}

async function waitForPlayer(): Promise<FakeWorkletNode> {
  await waitFor(() =>
    expect(FakeWorkletNode.instances.some((node) => node.name === 'baanzon-pcm-player')).toBe(true),
  );
  return FakeWorkletNode.instances.find((node) => node.name === 'baanzon-pcm-player')!;
}

describe('useVoiceRealtime (protocol v1)', () => {
  beforeEach(() => {
    mockToken.value = 'tok-123';
    FakeWebSocket.instances = [];
    FakeWorkletNode.instances = [];
    FakeAudioContext.instances = [];
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
    mockSessionToken();
    installAudioFakes();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'WebSocket');
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'fetch');
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'AudioContext');
    Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'AudioWorkletNode');
    Reflect.deleteProperty(navigator, 'mediaDevices');
    jest.restoreAllMocks();
  });

  it('surfaces an auth error without connecting when there is no token', async () => {
    mockToken.value = null;
    const { store } = renderRealtime();
    await waitFor(() => expect(store.get(voiceStatusAtom)).toBe('error'));
    expect(store.get(voiceErrorAtom)).toBeTruthy();
    expect(store.get(voiceErrorCodeAtom)).toBe('auth');
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('mints a session token and offers [voiceToken, baanzon.voice.v1] on the handshake', async () => {
    const fetchMock = mockSessionToken('voice-jwt');
    renderRealtime();
    const ws = await waitForSocket();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/voice/session-token',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok-123' }),
      }),
    );
    expect(ws.protocols).toEqual(['voice-jwt', VOICE_PROTOCOL]);
    expect(ws.url).toContain('/api/voice/realtime');
  });

  it('falls back to the auth token when the session-token call fails', async () => {
    const fn = jest.fn(() => Promise.reject(new Error('offline')));
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fn;
    renderRealtime();
    const ws = await waitForSocket();
    expect(ws.protocols).toEqual(['tok-123', VOICE_PROTOCOL]);
  });

  it('includes the active chat conversation id as cid', async () => {
    renderRealtime(jest.fn(), 'conv-123');
    const ws = await waitForSocket();
    expect(ws.url).toContain('cid=conv-123');
  });

  it('accumulates assistant deltas per turnId and replaces them with the final full text', async () => {
    const { store } = renderRealtime();
    const ws = await waitForSocket();

    act(() => {
      ws.emit({
        type: 'assistant-transcript',
        text: 'Hello ',
        delta: true,
        final: false,
        turnId: 't1',
        seq: 2,
      });
      ws.emit({
        type: 'assistant-transcript',
        text: 'world',
        delta: true,
        final: false,
        turnId: 't1',
        seq: 3,
      });
    });
    let lines = store.get(voiceTranscriptsAtom);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 'a-t1', text: 'Hello world', final: false });

    act(() => {
      ws.emit({
        type: 'assistant-transcript',
        text: 'Hello world!',
        delta: false,
        final: true,
        turnId: 't1',
        seq: 4,
      });
    });
    lines = store.get(voiceTranscriptsAtom);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 'a-t1', text: 'Hello world!', final: true });

    // Legacy full-only frames still append a settled line.
    act(() => {
      ws.emit({ type: 'assistant-transcript', text: 'Legacy reply', seq: 5 });
    });
    lines = store.get(voiceTranscriptsAtom);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ text: 'Legacy reply', final: true });

    // interrupted marks the streaming assistant line final + truncated.
    act(() => {
      ws.emit({
        type: 'assistant-transcript',
        text: 'Partial ',
        delta: true,
        final: false,
        turnId: 't2',
        seq: 6,
      });
      ws.emit({ type: 'interrupted', text: 'Partial', turnId: 't2', seq: 7 });
    });
    lines = store.get(voiceTranscriptsAtom);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatchObject({
      id: 'a-t2',
      text: 'Partial',
      final: true,
      interrupted: true,
    });
  });

  it('sends voice-change mid-session and handles server voice-change and mode frames', async () => {
    const { result, store } = renderRealtime();
    const ws = await waitForSocket();

    act(() => {
      result.current.setVoice('luna');
    });
    expect(ws.parsedSent()).toContainEqual({ type: 'voice-change', voice: 'luna' });
    expect(store.get(voiceSelectedVoiceAtom)).toBe('luna');

    act(() => {
      ws.emit({
        type: 'voice-change',
        voice: { id: 'nova', label: 'Nova' },
        seq: 2,
      });
      ws.emit({ type: 'mode', mode: 'hold-to-talk', seq: 3 });
    });
    expect(store.get(voiceSelectedVoiceAtom)).toBe('nova');
    expect(store.get(voiceVoicesAtom)).toContainEqual({ id: 'nova', label: 'Nova' });
    expect(store.get(voiceModeAtom)).toBe('hold-to-talk');
  });

  it('clears queued playback on audio-clear and sets barge-in', async () => {
    const { store } = renderRealtime();
    const ws = await waitForSocket();
    act(() => {
      ws.emit(readyFrame());
    });
    const player = await waitForPlayer();

    act(() => {
      ws.emit({ type: 'state', state: 'speaking', turnId: 't1', seq: 2 });
      ws.emit({ type: 'audio-clear', turnId: 't1', seq: 3 });
    });

    expect(player.port.postMessage).toHaveBeenCalledWith({ clear: true });
    expect(store.get(voiceBargeInAtom)).toBe(true);
    expect(store.get(voiceStatusAtom)).toBe('speaking');
  });

  it('sends playback-drained with the active turnId when local playback drains while speaking', async () => {
    const { store } = renderRealtime();
    const ws = await waitForSocket();
    act(() => {
      ws.emit(readyFrame());
    });
    const player = await waitForPlayer();

    act(() => {
      ws.emit({ type: 'state', state: 'speaking', turnId: 'turn-9', seq: 2 });
    });
    expect(store.get(voiceStatusAtom)).toBe('speaking');

    act(() => {
      player.port.onmessage?.({ data: { drained: true } });
    });
    expect(ws.parsedSent()).toContainEqual({
      type: 'playback-drained',
      turnId: 'turn-9',
    });
    expect(store.get(voiceStatusAtom)).toBe('listening');
  });

  it('reconnects with backoff and resumes the session by sid after a transient close', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const { onEnd, store } = renderRealtime();
    const ws1 = await waitForSocket();
    act(() => {
      ws1.emit(readyFrame({ sessionId: 'sess-1' }));
    });
    await waitForPlayer();
    const { getUserMedia } = navigator.mediaDevices as unknown as {
      getUserMedia: jest.Mock;
    };

    act(() => {
      ws1.closeFromServer();
    });
    expect(onEnd).not.toHaveBeenCalled();
    expect(store.get(voiceStatusAtom)).toBe('connecting');

    const ws2 = await waitForSocket(1);
    expect(ws2.url).toContain('sid=sess-1');
    expect(ws2.protocols).toEqual(['voice-jwt', VOICE_PROTOCOL]);

    act(() => {
      ws2.emit(readyFrame({ sessionId: 'sess-1', resumed: true, lastSeq: 5, seq: 6 }));
    });
    expect(ws2.parsedSent()).toContainEqual(
      expect.objectContaining({ type: 'resume', sessionId: 'sess-1' }),
    );
    expect(ws2.parsedSent().find((frame) => frame.type === 'start')).toBeUndefined();
    expect(store.get(voiceErrorAtom)).toBeNull();
    // The mic/audio graph survives the reconnect.
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('stops reconnecting for terminal errors and keeps the overlay error visible', async () => {
    const { store } = renderRealtime();
    const ws = await waitForSocket();
    act(() => {
      ws.emit({ type: 'error', code: 'evicted', message: 'Voice session moved elsewhere', seq: 2 });
    });
    expect(store.get(voiceStatusAtom)).toBe('error');
    expect(store.get(voiceErrorCodeAtom)).toBe('evicted');
    expect(store.get(voiceErrorAtom)).toBeTruthy();
    expect(ws.close).toHaveBeenCalled();

    act(() => {
      ws.closeFromServer();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('allows retry on rate/provider errors without tearing down the socket', async () => {
    const { store } = renderRealtime();
    const ws = await waitForSocket();
    act(() => {
      ws.emit({ type: 'error', code: 'provider', message: 'The voice reply failed', seq: 2 });
    });
    expect(store.get(voiceStatusAtom)).toBe('error');
    expect(store.get(voiceErrorCodeAtom)).toBe('provider');
    expect(ws.close).not.toHaveBeenCalled();
  });

  it('sends hold state frames for server-side hold-to-talk enforcement', async () => {
    const { result } = renderRealtime();
    const ws = await waitForSocket();
    ws.emit(readyFrame({ mode: 'hold-to-talk' }));
    act(() => {
      result.current.setHolding?.(true);
      result.current.setHolding?.(false);
    });
    const sent = ws.parsedSent();
    expect(sent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'hold', holding: true }),
        expect.objectContaining({ type: 'hold', holding: false }),
      ]),
    );
  });

  it('ends the session and notifies onEnd when the user ends it', async () => {
    const { result, onEnd } = renderRealtime();
    await waitForSocket();
    act(() => {
      result.current.end();
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('tracks tool-call status and never auto-approves side-effect tools', async () => {
    const { result, store } = renderRealtime();
    const ws = await waitForSocket();

    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c1',
        toolName: 'task_list',
        status: 'running',
        turnId: 't1',
        seq: 2,
      });
    });
    expect(store.get(voiceToolCallsAtom)).toEqual([
      expect.objectContaining({ callId: 'c1', toolName: 'task_list', status: 'running' }),
    ]);
    expect(result.current.toolCalls).toEqual([
      expect.objectContaining({ callId: 'c1', status: 'running' }),
    ]);

    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c2',
        toolName: 'task_create',
        status: 'pending-approval',
        approval: {
          category: 'side_effect',
          reason: 'This action changes your data and needs your confirmation.',
          allowedDecisions: ['approve', 'reject'],
        },
        turnId: 't1',
        seq: 3,
      });
    });
    expect(result.current.pendingToolApproval).toMatchObject({
      callId: 'c2',
      toolName: 'task_create',
      approval: { category: 'side_effect' },
    });
    expect(store.get(voicePendingToolApprovalAtom)).toMatchObject({ callId: 'c2' });
    expect(store.get(voiceToolCallsAtom).find((c) => c.callId === 'c2')).toMatchObject({
      status: 'pending-approval',
    });
    // Pending state alone never sends a confirmation frame.
    expect(ws.parsedSent().some((frame) => frame.type === 'tool-confirm')).toBe(false);

    act(() => {
      result.current.confirmTool('c2', true);
    });
    expect(ws.parsedSent()).toContainEqual({
      type: 'tool-confirm',
      callId: 'c2',
      approved: true,
    });
    expect(result.current.pendingToolApproval).toBeNull();
    expect(store.get(voicePendingToolApprovalAtom)).toBeNull();

    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c2',
        toolName: 'task_create',
        status: 'completed',
        turnId: 't1',
        seq: 4,
      });
    });
    expect(store.get(voiceToolCallsAtom).find((c) => c.callId === 'c2')).toMatchObject({
      status: 'completed',
    });
  });

  it('sends an explicit reject confirmation', async () => {
    const { result } = renderRealtime();
    const ws = await waitForSocket();
    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c3',
        toolName: 'office_create_document',
        status: 'pending-approval',
        approval: { category: 'destructive', reason: 'Needs approval.' },
        seq: 2,
      });
    });
    act(() => {
      result.current.confirmTool('c3', false);
    });
    expect(ws.parsedSent()).toContainEqual({
      type: 'tool-confirm',
      callId: 'c3',
      approved: false,
    });
    expect(result.current.pendingToolApproval).toBeNull();
  });

  it('clears pending approval on denied, cancelled, interrupted and state frames', async () => {
    const { result, store } = renderRealtime();
    const ws = await waitForSocket();

    const emitPending = (callId: string, seq: number) =>
      act(() => {
        ws.emit({
          type: 'tool-call',
          callId,
          toolName: 'task_create',
          status: 'pending-approval',
          approval: { category: 'side_effect', reason: 'Needs approval.' },
          seq,
        });
      });

    emitPending('c-denied', 2);
    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c-denied',
        toolName: 'task_create',
        status: 'denied',
        seq: 3,
      });
    });
    expect(result.current.pendingToolApproval).toBeNull();
    expect(store.get(voiceToolCallsAtom).find((c) => c.callId === 'c-denied')).toMatchObject({
      status: 'denied',
    });

    emitPending('c-cancelled', 4);
    act(() => {
      ws.emit({
        type: 'tool-call',
        callId: 'c-cancelled',
        toolName: 'task_create',
        status: 'cancelled',
        seq: 5,
      });
    });
    expect(result.current.pendingToolApproval).toBeNull();
    expect(store.get(voiceToolCallsAtom).find((c) => c.callId === 'c-cancelled')).toMatchObject({
      status: 'cancelled',
    });

    emitPending('c-interrupted', 6);
    act(() => {
      ws.emit({ type: 'interrupted', text: '', turnId: 't1', seq: 7 });
    });
    expect(result.current.pendingToolApproval).toBeNull();

    emitPending('c-listening', 8);
    act(() => {
      ws.emit({ type: 'state', state: 'listening', seq: 9 });
    });
    expect(result.current.pendingToolApproval).toBeNull();
  });
});
