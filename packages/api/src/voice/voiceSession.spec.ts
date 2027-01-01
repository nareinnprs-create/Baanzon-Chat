import type { FluxEvent, FluxStt } from './providers/sttFlux';
import type { VoiceSocket } from './session';
import { createVoiceGateway, type VoiceGatewayDeps } from './session';
import { DEFAULT_VOICE_CONFIG } from './config';

type VoiceChatOpts = Parameters<NonNullable<VoiceGatewayDeps['chat']>>[0];
type VoiceToolInput = Parameters<NonNullable<VoiceGatewayDeps['voiceTools']>['execute']>[0];

/** Fake browser socket: records sends, dispatches through captured handlers. */
function fakeSocket() {
  const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  const sends: Array<string | Buffer> = [];
  let closed = 0;
  const ws: VoiceSocket = {
    on: ((event: string, cb: (...args: unknown[]) => void) => {
      (handlers[event] ??= []).push(cb);
    }) as VoiceSocket['on'],
    send: (data) => sends.push(data),
    ping: () => {},
    close: () => {
      closed += 1;
    },
  };
  return {
    ws,
    sends,
    json: () => sends.filter((s) => typeof s === 'string').map((s) => JSON.parse(s as string)),
    closeCount: () => closed,
    emitMessage: (data: string | Buffer, isBinary = false) => {
      for (const cb of handlers.message ?? []) {
        cb(data as never, isBinary);
      }
    },
    emitClose: () => {
      for (const cb of handlers.close ?? []) {
        cb();
      }
    },
  };
}

/** Fake flux STT: the spec drives its event callback directly. */
function fakeStt(events: FluxEvent[]) {
  const audio: Buffer[] = [];
  let onEvent: ((e: FluxEvent) => void) | null = null;
  const stt: FluxStt = {
    sendAudio: (chunk) => audio.push(chunk),
    close: () => {},
    get usable() {
      return true;
    },
  };
  return {
    stt,
    audio,
    open: (opts: { onEvent: (e: FluxEvent) => void }) => {
      onEvent = opts.onEvent;
      return stt;
    },
    fire: () => {
      for (const e of events) {
        onEvent?.(e);
      }
    },
  };
}

/** Mono 16-bit WAV fixture: the sidecar's TTS output shape. */
function wav(samples: number[], rate: number): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, i) => data.writeInt16LE(sample, i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function makeDeps(overrides: Partial<VoiceGatewayDeps> = {}): {
  deps: VoiceGatewayDeps;
  saveTurns: Array<{ role: string; text: string }>;
  spoken: string[];
} {
  const saveTurns: Array<{ role: string; text: string }> = [];
  const spoken: string[] = [];
  const deps: VoiceGatewayDeps = {
    config: { ...DEFAULT_VOICE_CONFIG, eotTimeoutMs: 2500 },
    cf: { accountId: 'acc', token: 'cf-token' },
    llm: { baseUrl: 'https://llm.example/v1', apiKey: 'llm-key' },
    verifyToken: async () => 'user-1',
    tierOf: async () => 'free',
    usedSeconds: async () => 0,
    addSeconds: () => {},
    /** Default off in tests; whisper-path specs override with a fake. */
    whisper: async () => null,
    store: {
      loadContext: async () => ({
        conversationId: '11111111-1111-4111-8111-111111111111',
        turns: [],
        parentMessageId: null,
      }),
      saveTurn: async (input) => {
        saveTurns.push({ role: input.role, text: input.text });
        return `msg-${saveTurns.length}`;
      },
    },
    createStt: undefined,
    createTts: (opts) => ({
      speak: (text) => {
        spoken.push(text);
        if (spoken.length >= 2) {
          opts.onAudio(Buffer.from('pcm'));
        }
      },
      flush: () => {},
      close: () => {},
      get usable() {
        return true;
      },
    }),
    chat: async (opts) => {
      for (const piece of ['Hello there. ', 'Second sentence.']) {
        opts.onDelta(piece);
      }
      return 'Hello there. Second sentence.';
    },
    now: () => 1000,
    ...overrides,
  };
  return { deps, saveTurns, spoken };
}

describe('voice session', () => {
  it('rejects unauthenticated connections', async () => {
    const { deps } = makeDeps({ verifyToken: async () => null });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'bad' });
    expect(client.json()[0]).toMatchObject({ type: 'error', code: 'auth' });
    expect(client.closeCount()).toBe(1);
  });

  it('runs a full turn: audio → end-of-turn → spoken sentences → persisted turns', async () => {
    const stt = fakeStt([
      { kind: 'interim', text: 'hel' },
      { kind: 'end-of-turn', text: 'hello there' },
    ]);
    const { deps, saveTurns, spoken } = makeDeps({ createStt: stt.open });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt', cid: undefined });

    expect(client.json()).toEqual([
      expect.objectContaining({ type: 'ready', protocol: 'baanzon.voice.v1' }),
      expect.objectContaining({ type: 'state', state: 'listening' }),
    ]);

    client.emitMessage(JSON.stringify({ type: 'start' }));
    client.emitMessage(Buffer.from('audio'), true);
    stt.fire();

    await new Promise((r) => setTimeout(r, 5));
    const msgs = client.json();
    expect(msgs.some((m) => m.type === 'user-transcript' && m.final === true)).toBe(true);
    expect(spoken).toEqual(['Hello there.', 'Second sentence.']);
    expect(msgs.filter((m) => m.type === 'state').map((m) => m.state)).toEqual([
      'listening',
      'thinking',
      'speaking',
    ]);
    expect(
      msgs.some(
        (m) => m.type === 'assistant-transcript' && m.text === 'Hello there. Second sentence.',
      ),
    ).toBe(true);
    expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
    expect(saveTurns[1].text).toBe('Hello there. Second sentence.');
  });

  it('barge-in aborts the reply, persists only spoken sentences, returns to listening', async () => {
    const stt = fakeStt([{ kind: 'end-of-turn', text: 'tell me a long story' }]);
    const { deps, saveTurns, spoken } = makeDeps({
      createStt: stt.open,
      chat: (opts) =>
        new Promise((resolve) => {
          opts.onDelta('Once. ');
          // Simulate the abort arriving while the stream is still open.
          opts.signal?.addEventListener('abort', () => resolve('Once. Once.'));
        }),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'start' }));
    stt.fire();
    await new Promise((r) => setTimeout(r, 5));
    client.emitMessage(JSON.stringify({ type: 'barge-in' }));
    await new Promise((r) => setTimeout(r, 5));

    const msgs = client.json();
    expect(msgs.some((m) => m.type === 'interrupted' && m.text === 'Once.')).toBe(true);
    expect(msgs.some((m) => m.type === 'state' && m.state === 'listening')).toBe(true);
    expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
    expect(saveTurns[1].text).toBe('Once.');
    // No further sentences are spoken after the interrupt.
    expect(spoken).toEqual(['Once.']);
  });

  it('replaces a previous session for the same user', async () => {
    const { deps } = makeDeps();
    const gateway = createVoiceGateway(deps);
    const first = fakeSocket();
    const second = fakeSocket();
    await gateway.handleConnection(first.ws, { token: 'jwt' });
    await gateway.handleConnection(second.ws, { token: 'jwt' });
    expect(first.closeCount()).toBe(1);
    expect(second.closeCount()).toBe(0);
  });

  it('re-decodes non-Latin turns with whisper and speaks them with the server voice', async () => {
    const stt = fakeStt([{ kind: 'end-of-turn', text: 'gujarati words' }]);
    const whisperCalls: Buffer[] = [];
    const synthCalls: Array<{ text: string; lang: string }> = [];
    const { deps, saveTurns, spoken } = makeDeps({
      createStt: stt.open,
      whisper: async (opts) => {
        whisperCalls.push(opts.audio);
        return { text: 'gujarati transcript', language: 'gu' };
      },
      synthesize: async (text, lang) => {
        synthCalls.push({ text, lang });
        return { buffer: wav([100, 200, 300, 400], 16000), mime: 'audio/wav' };
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'start' }));
    client.emitMessage(Buffer.from('pcm-audio'), true);
    stt.fire();
    await new Promise((r) => setTimeout(r, 25));

    const msgs = client.json();
    // flux's English-guessed transcript is replaced by the whisper text.
    expect(msgs.some((m) => m.type === 'user-transcript' && m.text === 'gujarati transcript')).toBe(
      true,
    );
    // Playback is synthesized server-side: no removed legacy tts-mode frame is sent.
    expect(msgs.some((m) => (m as { type: string }).type === 'tts-mode')).toBe(false);
    expect(spoken).toEqual([]);
    expect(whisperCalls.length).toBe(1);
    expect(synthCalls.map((c) => c.lang)).toEqual(['gu', 'gu']);
    // 16 kHz -> 24 kHz: 4 samples in, 6 samples out, pushed as PCM frames.
    const audio = client.sends.filter((s): s is Buffer => Buffer.isBuffer(s));
    expect(audio.map((b) => b.length)).toEqual([12, 12]);
    expect(saveTurns.map((t) => t.text)).toEqual([
      'gujarati transcript',
      'Hello there. Second sentence.',
    ]);
    expect(
      msgs.some(
        (m) => m.type === 'assistant-transcript' && m.text === 'Hello there. Second sentence.',
      ),
    ).toBe(true);
  });

  it('uses Bhashini ASR for a pinned Urdu turn instead of Whisper auto-detect', async () => {
    const stt = fakeStt([{ kind: 'end-of-turn', text: 'urdu words' }]);
    const bhashiniCalls: Array<{ language: string; sampleRate: number; bytes: number }> = [];
    const whisperCalls: Array<{ language?: string }> = [];
    const synthCalls: Array<{ text: string; lang: string }> = [];
    const { deps, saveTurns } = makeDeps({
      config: { ...DEFAULT_VOICE_CONFIG, sttLanguage: 'ur' },
      createStt: stt.open,
      bhashiniStt: async (opts) => {
        bhashiniCalls.push({
          language: opts.language,
          sampleRate: opts.sampleRate,
          bytes: opts.audio.length,
        });
        return { ok: true, text: 'السلام علیکم', language: 'ur' };
      },
      whisper: async (opts) => {
        whisperCalls.push({ language: opts.language });
        return null;
      },
      synthesize: async (text, lang) => {
        synthCalls.push({ text, lang });
        return { buffer: wav([100, 200, 300, 400], 16000), mime: 'audio/wav' };
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'start' }));
    client.emitMessage(Buffer.from('pcm-audio'), true);
    stt.fire();
    await new Promise((r) => setTimeout(r, 25));

    expect(bhashiniCalls).toHaveLength(1);
    expect(bhashiniCalls[0]).toMatchObject({ language: 'ur', sampleRate: 16000 });
    expect(bhashiniCalls[0].bytes).toBeGreaterThan(44);
    expect(whisperCalls).toEqual([]);
    expect(synthCalls.map((c) => c.lang)).toEqual(['ur', 'ur']);
    const msgs = client.json();
    expect(
      msgs.some((m) => m.type === 'user-transcript' && m.final && m.text === 'السلام علیکم'),
    ).toBe(true);
    expect(saveTurns[0].text).toBe('السلام علیکم');
  });

  it('falls back to Whisper with the pinned language when Bhashini is unavailable', async () => {
    const stt = fakeStt([{ kind: 'end-of-turn', text: 'raw' }]);
    const whisperCalls: Array<{ language?: string }> = [];
    const { deps } = makeDeps({
      config: { ...DEFAULT_VOICE_CONFIG, sttLanguage: 'ur' },
      createStt: stt.open,
      bhashiniStt: async () => ({
        ok: false as const,
        code: 'unconfigured' as const,
        message: 'not configured',
      }),
      whisper: async (opts) => {
        whisperCalls.push({ language: opts.language });
        return { text: 'ہیلو', language: 'ur' };
      },
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'start' }));
    client.emitMessage(Buffer.from('pcm-audio'), true);
    stt.fire();
    await new Promise((r) => setTimeout(r, 25));

    expect(whisperCalls).toEqual([{ language: 'ur' }]);
    expect(
      client.json().some((m) => m.type === 'user-transcript' && m.final && m.text === 'ہیلو'),
    ).toBe(true);
  });

  it('re-decodes Whisper-detected Urdu through Bhashini when configured', async () => {
    const stt = fakeStt([{ kind: 'end-of-turn', text: 'urdu guess' }]);
    const bhashiniCalls: string[] = [];
    const { deps } = makeDeps({
      createStt: stt.open,
      bhashiniStt: async (opts) => {
        bhashiniCalls.push(opts.language);
        return { ok: true, text: 'السلام', language: 'ur' };
      },
      whisper: async () => ({ text: 'raw', language: 'ur' }),
    });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    client.emitMessage(JSON.stringify({ type: 'start' }));
    client.emitMessage(Buffer.from('pcm-audio'), true);
    stt.fire();
    await new Promise((r) => setTimeout(r, 25));
    expect(bhashiniCalls).toEqual(['ur']);
    expect(
      client.json().some((m) => m.type === 'user-transcript' && m.final && m.text === 'السلام'),
    ).toBe(true);
  });

  it('caps out users with no remaining seconds', async () => {
    const { deps } = makeDeps({ usedSeconds: async () => 601 });
    const gateway = createVoiceGateway(deps);
    const client = fakeSocket();
    await gateway.handleConnection(client.ws, { token: 'jwt' });
    expect(client.json()[0]).toMatchObject({ type: 'error', code: 'cap' });
    expect(client.closeCount()).toBe(1);
  });

  describe('voice.tools', () => {
    const wait = (ms = 25) => new Promise((r) => setTimeout(r, ms));

    function toolBridge(
      executed: VoiceToolInput[],
      execute?: (input: VoiceToolInput) => Promise<string>,
    ) {
      return {
        definitions: [
          { name: 'task_list', description: 'List tasks', parameters: { type: 'object' } },
          { name: 'task_create', description: 'Create task', parameters: { type: 'object' } },
        ],
        execute:
          execute ??
          (async (input: VoiceToolInput) => {
            executed.push(input);
            return JSON.stringify({ ok: true, summary: 'done' });
          }),
      };
    }

    it('keeps tools off by default when voice.tools is not enabled', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'list my tasks' }]);
      let seenTools: unknown = 'unset';
      const executed: VoiceToolInput[] = [];
      const { deps, saveTurns } = makeDeps({
        createStt: stt.open,
        flags: {},
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          seenTools = opts.tools;
          opts.onDelta('No tools here.');
          return 'No tools here.';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait();
      expect(seenTools).toBeUndefined();
      expect(executed).toEqual([]);
      expect(client.json().some((m) => m.type === 'tool-call')).toBe(false);
      expect(saveTurns.map((t) => t.text)).toEqual(['list my tasks', 'No tools here.']);
    });

    it('streams assistant deltas when the tool loop round has no tool calls', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'say hello' }]);
      const executed: VoiceToolInput[] = [];
      const { deps, saveTurns, spoken } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          opts.onDelta?.('Hello ');
          opts.onDelta?.('there. Second sentence.');
          return 'Hello there. Second sentence.';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      stt.fire();
      await wait();
      const deltas = client
        .json()
        .filter((m) => m.type === 'assistant-transcript' && m.delta === true)
        .map((m) => m.text);
      expect(deltas).toEqual(['Hello ', 'there. Second sentence.']);
      expect(spoken).toEqual(['Hello there.', 'Second sentence.']);
      expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
      expect(saveTurns[1].text).toBe('Hello there. Second sentence.');
    });

    it('runs read-only tools automatically and persists only the final reply', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'list my tasks' }]);
      const executed: VoiceToolInput[] = [];
      const chatCalls: VoiceChatOpts[] = [];
      let call = 0;
      const { deps, saveTurns, spoken } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          chatCalls.push(opts);
          if (call++ === 0) {
            opts.onToolCalls?.([
              {
                id: 'call-read',
                type: 'function',
                function: { name: 'task_list', arguments: '{"limit":2}' },
              },
            ]);
            return '';
          }
          opts.onDelta('You have two tasks.');
          return 'You have two tasks.';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait(40);

      expect(chatCalls[0].tools?.map((t) => t.function.name)).toEqual(['task_list', 'task_create']);
      expect(executed).toHaveLength(1);
      expect(executed[0]).toMatchObject({
        userId: 'user-1',
        conversationId: '11111111-1111-4111-8111-111111111111',
        name: 'task_list',
        args: { limit: 2 },
      });
      const msgs = client.json();
      expect(msgs.some((m) => m.type === 'tool-call' && m.status === 'pending-approval')).toBe(
        false,
      );
      expect(
        msgs.filter((m) => m.type === 'tool-call' && m.callId === 'call-read').map((m) => m.status),
      ).toEqual(['running', 'completed']);
      expect(spoken).toEqual(['You have two tasks.']);
      expect(saveTurns.map((t) => t.role)).toEqual(['user', 'assistant']);
      expect(saveTurns[1].text).toBe('You have two tasks.');
      expect(chatCalls[1].messages.some((m) => m.role === 'tool')).toBe(true);
    });

    it('requires explicit confirmation for side-effect tools and never auto-approves', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'remind me to call mom' }]);
      const executed: VoiceToolInput[] = [];
      let call = 0;
      const { deps, saveTurns } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          if (call++ === 0) {
            opts.onToolCalls?.([
              {
                id: 'call-write',
                type: 'function',
                function: { name: 'task_create', arguments: '{"title":"Call mom"}' },
              },
            ]);
            return '';
          }
          return 'Task created.';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait(40);

      expect(executed).toEqual([]);
      const pending = client
        .json()
        .find((m) => m.type === 'tool-call' && m.status === 'pending-approval');
      expect(pending).toMatchObject({
        callId: 'call-write',
        toolName: 'task_create',
        approval: { category: 'side_effect' },
      });

      client.emitMessage(
        JSON.stringify({ type: 'tool-confirm', callId: 'call-write', approved: true }),
      );
      await wait(40);
      expect(executed).toHaveLength(1);
      expect(executed[0]).toMatchObject({ name: 'task_create', args: { title: 'Call mom' } });
      const statuses = client
        .json()
        .filter((m) => m.type === 'tool-call' && m.callId === 'call-write')
        .map((m) => m.status);
      expect(statuses).toEqual(['pending-approval', 'running', 'completed']);
      expect(saveTurns[1].text).toBe('Task created.');
    });

    it('denies side-effect tools when confirmation is rejected', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'create a task' }]);
      const executed: VoiceToolInput[] = [];
      let call = 0;
      const { deps } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          if (call++ === 0) {
            opts.onToolCalls?.([
              {
                id: 'call-deny',
                type: 'function',
                function: { name: 'task_create', arguments: '{"title":"x"}' },
              },
            ]);
            return '';
          }
          return 'Okay, not created.';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait(40);
      client.emitMessage(
        JSON.stringify({ type: 'tool-confirm', callId: 'call-deny', approved: false }),
      );
      await wait(40);
      expect(executed).toEqual([]);
      expect(client.json().some((m) => m.type === 'tool-call' && m.status === 'denied')).toBe(true);
      expect(
        client
          .json()
          .some(
            (m) => m.type === 'assistant-transcript' && m.final && m.text === 'Okay, not created.',
          ),
      ).toBe(true);
    });

    it('cancels a pending confirmation on barge-in without executing the tool', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'create a task' }]);
      const executed: VoiceToolInput[] = [];
      const { deps, saveTurns } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed),
        chat: async (opts) => {
          opts.onToolCalls?.([
            {
              id: 'call-pending',
              type: 'function',
              function: { name: 'task_create', arguments: '{"title":"x"}' },
            },
          ]);
          return '';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait(40);
      expect(
        client.json().some((m) => m.type === 'tool-call' && m.status === 'pending-approval'),
      ).toBe(true);
      client.emitMessage(JSON.stringify({ type: 'barge-in' }));
      await wait(40);
      expect(executed).toEqual([]);
      expect(client.json().some((m) => m.type === 'tool-call' && m.status === 'completed')).toBe(
        false,
      );
      expect(saveTurns.map((t) => t.role)).toEqual(['user']);
    });

    it('aborts an in-flight tool when the user barges in', async () => {
      const stt = fakeStt([{ kind: 'end-of-turn', text: 'list my tasks' }]);
      let seenSignal: AbortSignal | undefined;
      const executed: VoiceToolInput[] = [];
      const { deps, saveTurns } = makeDeps({
        createStt: stt.open,
        flags: { 'voice.tools': true },
        voiceTools: toolBridge(executed, async (input) => {
          executed.push(input);
          seenSignal = input.signal;
          return new Promise<string>((_, reject) => {
            input.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        }),
        chat: async (opts) => {
          opts.onToolCalls?.([
            {
              id: 'call-running',
              type: 'function',
              function: { name: 'task_list', arguments: '{}' },
            },
          ]);
          return '';
        },
      });
      const gateway = createVoiceGateway(deps);
      const client = fakeSocket();
      await gateway.handleConnection(client.ws, { token: 'jwt' });
      client.emitMessage(JSON.stringify({ type: 'start' }));
      stt.fire();
      await wait(40);
      expect(executed).toHaveLength(1);
      client.emitMessage(JSON.stringify({ type: 'barge-in' }));
      await wait(40);
      expect(seenSignal?.aborted).toBe(true);
      expect(client.json().some((m) => m.type === 'tool-call' && m.status === 'completed')).toBe(
        false,
      );
      expect(saveTurns.map((t) => t.role)).toEqual(['user']);
    });
  });
});
