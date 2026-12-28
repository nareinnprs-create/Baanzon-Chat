import type WebSocketType from 'ws';
import type { BhashiniSttResult, BhashiniTtsResult } from './providers/bhashini';
import {
  CLIENT_SAMPLE_RATE,
  PLAYBACK_SAMPLE_RATE,
  type ServerVoiceMessage,
  type VoiceCatalogEntry,
  type VoiceConfig,
  type VoiceMode,
  type VoiceTurn,
  type VoiceTier,
} from './types';
import { detectLanguage, encodeWav, sttWhisper } from './providers/sttWhisper';
import { streamChat, type VoiceChatMessage } from './providers/llmOpraiz';
import { openNovaStt, type NovaSttOptions } from './providers/sttNova';
import { normalizeVoiceLang, resolveVoiceLang } from './transcript';
import { openFluxStt, type FluxStt } from './providers/sttFlux';
import { openAuraTts, type AuraTts } from './providers/ttsAura';
import { createSentenceSplitter } from './providers/sentences';
import { normalizeTier, remainingSeconds } from './caps';

/**
 * Voice turn orchestrator: one pod-side state machine per connected client.
 * Mic audio in → flux STT → Opraiz LLM (streaming) → sentence splitter →
 * aura TTS → playback audio out. Everything a test or a v2 GPU swap needs
 * arrives through `deps`; nothing here imports app singletons.
 */

/** Minimal surface of the `ws` socket the session touches. */
export interface VoiceSocket {
  on(event: 'message', cb: (data: WebSocketType.RawData, isBinary: boolean) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
  send(data: string | Buffer): void;
  ping(): void;
  close(code?: number, reason?: string): void;
}

export interface VoiceGatewayDeps {
  config: VoiceConfig;
  cf: { accountId: string; token: string };
  llm: { baseUrl: string; apiKey: string };
  /** JWT verify → userId, or null when the token is invalid. */
  verifyToken: (token: string) => Promise<string | null>;
  /** The user's subscription tier, mirroring the images-generate lookup. */
  tierOf: (userId: string) => Promise<string | null>;
  /** Seconds already consumed today for the user's tier. */
  usedSeconds: (userId: string, tier: VoiceTier) => Promise<number>;
  /** Add seconds to the user's daily counter (fire-and-forget friendly). */
  addSeconds: (userId: string, tier: VoiceTier, seconds: number) => void;
  store: {
    /** Thread snapshot: last turns (chronological) + chain anchor. */
    loadContext(
      userId: string,
      conversationId?: string,
    ): Promise<{
      conversationId: string;
      turns: VoiceTurn[];
      instructions?: string;
      parentMessageId?: string | null;
    } | null>;
    /** Persist one turn; returns the saved message id. */
    saveTurn(input: {
      userId: string;
      conversationId: string;
      parentMessageId?: string | null;
      role: 'user' | 'assistant';
      text: string;
    }): Promise<string | null>;
  };
  /** Test seams. */
  createStt?: (opts: NovaSttOptions) => FluxStt;
  createTts?: typeof openAuraTts;
  /**
   * Non-English speech out (aura is English-only). The same provider ladder as
   * read-aloud; WAV bytes are converted to playback PCM here, so no device
   * voice is ever involved.
   */
  synthesize?: (text: string, lang: string) => Promise<{ buffer: Buffer; mime: string }>;
  /** Env-gated Bhashini ULCA ASR; receives WAV bytes and a pinned language. */
  bhashiniStt?: (opts: {
    audio: Buffer;
    language: string;
    sampleRate: number;
  }) => Promise<BhashiniSttResult>;
  /** Env-gated Bhashini ULCA TTS fallback when `synthesize` is absent. */
  bhashiniTts?: (opts: { text: string; language: string }) => Promise<BhashiniTtsResult>;
  chat?: typeof streamChat;
  whisper?: typeof sttWhisper;
  now?: () => number;
  log?: (level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>) => void;
}

const METER_INTERVAL_SECONDS = 30;
/** CF edge idles WebSockets ~100s; pings keep both directions warm. */
const PING_INTERVAL_MS = 25_000;
/** Muted keepalive: 1s of silence at 16kHz linear16. */
const SILENCE_FRAME = Buffer.alloc(CLIENT_SAMPLE_RATE * 2, 0);
/** CF's edge idles a socket after ~5s of quiet; stay under it. */
const SILENCE_INTERVAL_MS = 2000;

export interface VoiceGateway {
  handleConnection(ws: VoiceSocket, auth: { token?: string; cid?: string }): Promise<void>;
}

/**
 * WAV -> 24 kHz mono PCM16 for the client's playback worklet.
 *
 * The sidecar emits mono 16-bit WAV at the model's rate (Kokoro 24 kHz, MMS
 * 16 kHz), so only MMS needs the linear resample. Returns null when the bytes
 * are not mono 16-bit PCM.
 */
export function toPlaybackPcm(wav: Buffer): Buffer | null {
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(body + 2);
      sampleRate = wav.readUInt32LE(body + 4);
      bits = wav.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (bits !== 16 || channels !== 1 || sampleRate === 0) {
        return null;
      }
      const pcm = wav.subarray(body, Math.min(body + size, wav.length));
      if (sampleRate === PLAYBACK_SAMPLE_RATE) {
        return Buffer.from(pcm);
      }
      const ratio = PLAYBACK_SAMPLE_RATE / sampleRate;
      const inCount = Math.floor(pcm.length / 2);
      const outCount = Math.floor(inCount * ratio);
      const out = Buffer.alloc(outCount * 2);
      for (let i = 0; i < outCount; i += 1) {
        const src = i / ratio;
        const i0 = Math.floor(src);
        const i1 = Math.min(i0 + 1, inCount - 1);
        const a = pcm.readInt16LE(i0 * 2);
        const b = pcm.readInt16LE(i1 * 2);
        out.writeInt16LE(Math.round(a + (b - a) * (src - i0)), i * 2);
      }
      return out;
    }
    offset = body + size + (size % 2);
  }
  return null;
}

export function createVoiceGateway(deps: VoiceGatewayDeps): VoiceGateway {
  /**
   * Nova-3 streams English well (punctuation + native end-of-turn) but its
   * `language=multi` transliterates Indic speech into Devanagari instead of
   * transcribing it, and per-language codes are rejected by the Cloudflare
   * proxy. It is therefore only safe when the operator has pinned a single
   * language; `auto` keeps flux plus the Whisper re-decode, which is the only
   * path that transcribes Indic correctly.
   */
  const novaRequested = /nova/i.test(String(deps.config.sttModel || ''));
  const novaSafe = novaRequested && deps.config.sttLanguage !== 'auto';
  const createStt = deps.createStt ?? (novaSafe ? openNovaStt : openFluxStt);
  const createTts = deps.createTts ?? openAuraTts;
  const chat = deps.chat ?? streamChat;
  const whisper = deps.whisper ?? sttWhisper;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  // One voice session per user: the map holds each session's closer so a
  // fresh connection can replace a stale one.
  const sessions = new Map<string, () => void>();

  return { handleConnection };

  async function handleConnection(ws: VoiceSocket, auth: { token?: string; cid?: string }) {
    let closed = false;
    const userId = auth.token ? await deps.verifyToken(auth.token) : null;
    if (!userId) {
      send(ws, { type: 'error', code: 'auth', message: 'Authentication required' });
      ws.close(1008, 'unauthorized');
      return;
    }
    // Alias keeps TS's non-null narrowing alive inside the nested closures.
    const uid: string = userId;

    let voice: VoiceCatalogEntry | undefined;
    const mode: VoiceMode = deps.config.defaultMode;
    // Boxed so closures can read/write it without TS narrowing fights.
    type TurnState = 'listening' | 'thinking' | 'speaking';
    // Reads go through a function so TS can't narrow the box across closures.
    const box: { value: TurnState } = { value: 'listening' };
    const state = (): TurnState => box.value;
    let muted = false;
    let currentUserText = '';
    let lastClientAudio = 0;
    let lastTtsAudio = 0;
    /** Stream finished; the drain detector may return the session to listening. */
    let llmDoneAt = 0;

    let stt: FluxStt | null = null;
    let sttOpenedAt = 0;
    let tts: AuraTts | null = null;
    let abort: AbortController | null = null;
    let spokenSentences = '';
    let meterAnchor = now();
    /** Set by `interrupt`, checked after the aborted stream resolves. */
    let turnInterrupted = false;
    /** Mic PCM since the last end-of-turn: the whisper re-decode's input. */
    let turnPcm: Buffer[] = [];
    let turnPcmBytes = 0;
    let turnLang = 'en';
    /** Serialises non-English synthesis so sentences stay in order. */
    let speechQueue: Promise<void> = Promise.resolve();

    const previous = sessions.get(uid);
    if (previous) {
      previous();
    }

    const tier = normalizeTier(await deps.tierOf(uid));
    const remaining = remainingSeconds(
      tier,
      await deps.usedSeconds(uid, tier),
      deps.config.tierMinutes,
    );
    if (remaining <= 0) {
      send(ws, { type: 'error', code: 'cap', message: "You're out of voice time for today" });
      ws.close(1000, 'cap');
      return;
    }

    const loaded = await deps.store.loadContext(uid, auth.cid);
    if (!loaded) {
      send(ws, { type: 'error', code: 'server', message: 'Could not start the voice session' });
      ws.close(1011, 'no-context');
      return;
    }
    const ctx = loaded;

    const session = { close };
    sessions.set(uid, () => session.close());

    // .unref(): the pod's lifetime belongs to the HTTP server, not these.
    const meter = setInterval(() => {
      if (closed) {
        return;
      }
      deps.addSeconds(uid, tier, METER_INTERVAL_SECONDS);
      meterAnchor = now();
      void (async () => {
        const left = remainingSeconds(
          tier,
          await deps.usedSeconds(uid, tier),
          deps.config.tierMinutes,
        );
        if (left <= 0) {
          send(ws, { type: 'error', code: 'cap', message: "You're out of voice time for today" });
          close();
        }
      })();
    }, METER_INTERVAL_SECONDS * 1000);
    meter.unref();

    const ping = setInterval(() => {
      if (!closed) {
        ws.ping();
      }
    }, PING_INTERVAL_MS);
    ping.unref();

    const silence = setInterval(() => {
      // CF's edge injects `{"type":"KeepAlive"}` after ~5s of client quiet
      // and flux closes the socket on it (1011). Stream silence while the
      // user is idle so the edge never sees a quiet socket; if it dies
      // anyway, reopen it so the next utterance still lands.
      if (closed) {
        return;
      }
      if (!stt?.usable) {
        // Grace so a still-connecting socket isn't recreated every tick.
        if (now() - sttOpenedAt > 5000) {
          stt = openStt();
        }
        return;
      }
      if (muted || now() - lastClientAudio > 1500) {
        stt.sendAudio(SILENCE_FRAME);
      }
      // TTS drain: once the LLM stream is finished, return to listening only
      // after the last audio frame, so late PCM bytes are never dropped.
      // With no audio yet (aura connect ~1s + synth latency), wait longer -
      // flipping early would drop the whole reply's audio.
      if (
        llmDoneAt &&
        (state() === 'speaking' || state() === 'thinking') &&
        (lastTtsAudio > 0 ? now() - lastTtsAudio > 2000 : now() - llmDoneAt > 8000)
      ) {
        backToListening();
      }
    }, SILENCE_INTERVAL_MS);
    silence.unref();

    ws.on('close', () => close('client closed'));
    ws.on('error', (err) => {
      log('warn', 'voice ws error', { userId: uid, error: err.message });
      close('socket error');
    });
    ws.on('message', (data, isBinary) => {
      if (closed) {
        return;
      }
      if (isBinary) {
        onAudio(data as Buffer);
        return;
      }
      onControl(String(data));
    });

    // Providers open lazily; `ready` lands first so the client can show UI.
    // flux opens now anyway: its connect handshake takes ~1s, and a user
    // already mid-utterance would lose that audio if it opened on first
    // audio instead.
    stt = openStt();
    send(ws, {
      type: 'ready',
      voices: deps.config.voices,
      mode,
      captions: deps.config.captionsDefault,
      remainingSeconds: remaining,
    });
    send(ws, { type: 'state', state: 'listening' });

    function onControl(raw: string) {
      let msg: { type?: string; [key: string]: unknown };
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      switch (msg.type) {
        case 'start': {
          if (typeof msg.voice === 'string') {
            voice = deps.config.voices.find((v) => v.id === msg.voice);
          }
          if (msg.muted === true) {
            muted = true;
          }
          if (!stt?.usable) {
            stt = openStt();
          }
          // tts stays lazy: an aura socket idling through the user's speech
          // gets killed by the CF edge, and its first Speak would be lost.
          break;
        }
        case 'mute':
          muted = msg.muted === true;
          break;
        case 'tts-done':
          // Legacy clients report local playback completion; playback is
          // server-side now, so the drain detector owns the handoff.
          break;
        case 'barge-in':
          interrupt();
          break;
        case 'stop':
          close('client stop');
          break;
        case 'ping':
          send(ws, { type: 'pong' });
          break;
        default:
          break;
      }
    }

    function onAudio(chunk: Buffer) {
      lastClientAudio = now();
      if (muted || state() !== 'listening') {
        return;
      }
      // Cap the turn buffer at 90s of PCM: whisper decodes the whole clip,
      // and a runaway buffer would eat pod memory on an idle session.
      if (turnPcmBytes < CLIENT_SAMPLE_RATE * 2 * 90) {
        turnPcm.push(chunk);
        turnPcmBytes += chunk.length;
      }
      if (!stt?.usable) {
        // Same grace as the silence interval: without it a dead socket
        // becomes one CF reconnect per frame, and CF answers with 429s.
        if (now() - sttOpenedAt > 5000) {
          stt = openStt();
        }
        return;
      }
      stt.sendAudio(chunk);
    }

    function openStt(): FluxStt {
      sttOpenedAt = now();
      return createStt({
        accountId: deps.cf.accountId,
        token: deps.cf.token,
        model: deps.config.sttModel,
        language: deps.config.sttLanguage,
        sampleRate: CLIENT_SAMPLE_RATE,
        eotThreshold: deps.config.eotThreshold,
        eotTimeoutMs: deps.config.eotTimeoutMs,
        eagerEotThreshold: deps.config.eagerEotThreshold,
        onEvent: (event) => {
          if (closed) {
            return;
          }
          if (event.kind === 'error') {
            log('warn', 'voice stt error', { userId: uid, error: event.message });
            return;
          }
          if (event.kind === 'interim' && event.text) {
            send(ws, { type: 'user-transcript', text: event.text, final: false });
            return;
          }
          if (event.kind === 'end-of-turn' && state() === 'listening' && event.text.trim()) {
            const pcm = Buffer.concat(turnPcm);
            turnPcm = [];
            turnPcmBytes = 0;
            void beginTurn(event.text.trim(), pcm);
          }
        },
      });
    }

    function openTts(speaker?: string): AuraTts {
      return createTts({
        accountId: deps.cf.accountId,
        token: deps.cf.token,
        speaker,
        onAudio: (pcm) => {
          lastTtsAudio = now();
          if (!closed && state() === 'speaking') {
            ws.send(pcm);
          }
        },
        onError: (message) => log('warn', 'voice tts error', { userId: uid, error: message }),
      });
    }

    async function beginTurn(text: string, pcm: Buffer) {
      box.value = 'thinking';
      send(ws, { type: 'state', state: 'thinking' });

      // Language: Nova-3 streams every supported language, so its transcript
      // is authoritative and the ~1s Whisper re-decode is skipped. Flux only
      // streams English and its guess for foreign audio arrives as Latin-script
      // garbage no heuristic can catch, so it keeps the re-decode. Operators
      // serving English-only traffic set `sttLanguage: 'en'` to skip it too.
      const pinnedRaw =
        deps.config.sttLanguage && deps.config.sttLanguage !== 'auto'
          ? (normalizeVoiceLang(deps.config.sttLanguage) ?? deps.config.sttLanguage)
          : undefined;
      const skipDecode = deps.config.sttLanguage === 'en' || (novaSafe && text.trim().length > 0);
      if (pcm.length > 0 && !skipDecode) {
        let decodedText = '';
        let decodedLang = '';
        let usedBhashini = false;
        let bhashiniAttempted = false;
        // Pinned Indic/Urdu turns prefer Bhashini ULCA when configured; Whisper
        // auto-detect mislabels short Urdu/Tamil/Marathi clips.
        if (deps.bhashiniStt && pinnedRaw && pinnedRaw !== 'en') {
          bhashiniAttempted = true;
          const bhashini = await deps.bhashiniStt({
            audio: encodeWav(pcm, CLIENT_SAMPLE_RATE),
            language: pinnedRaw,
            sampleRate: CLIENT_SAMPLE_RATE,
          });
          if (bhashini.ok && bhashini.text.trim()) {
            decodedText = bhashini.text.trim();
            decodedLang = normalizeVoiceLang(bhashini.language) ?? pinnedRaw;
            usedBhashini = true;
          }
        }
        if (!usedBhashini) {
          const decoded = await whisper({
            accountId: deps.cf.accountId,
            token: deps.cf.token,
            audio: pcm,
            sampleRate: CLIENT_SAMPLE_RATE,
            ...(pinnedRaw && pinnedRaw !== 'en' ? { language: pinnedRaw } : {}),
          });
          if (decoded && decoded.text) {
            decodedText = decoded.text;
            decodedLang = decoded.language;
            if (
              !bhashiniAttempted &&
              deps.bhashiniStt &&
              normalizeVoiceLang(decoded.language) === 'ur'
            ) {
              const bhashini = await deps.bhashiniStt({
                audio: encodeWav(pcm, CLIENT_SAMPLE_RATE),
                language: 'ur',
                sampleRate: CLIENT_SAMPLE_RATE,
              });
              if (bhashini.ok && bhashini.text.trim()) {
                decodedText = bhashini.text.trim();
                decodedLang = 'ur';
              }
            }
          }
        }
        if (decodedText) {
          text = decodedText;
          turnLang = decodedLang;
        } else {
          // Whisper failed: keep the streamed text, but attribute the language
          // so a non-Latin transcript still reaches the client-TTS path.
          turnLang = detectLanguage(text);
        }
      } else if (skipDecode) {
        // The script of the transcript is the best signal available; a pinned
        // language survives inside its own script family.
        turnLang = resolveVoiceLang(deps.config.sttLanguage, text) ?? detectLanguage(text);
      }
      send(ws, { type: 'user-transcript', text, final: true });
      currentUserText = text;

      const userMessageId = await deps.store.saveTurn({
        userId: uid,
        conversationId: ctx.conversationId,
        parentMessageId: ctx.parentMessageId ?? null,
        role: 'user',
        text,
      });
      if (userMessageId) {
        ctx.parentMessageId = userMessageId;
      }

      spokenSentences = '';
      const splitter = createSentenceSplitter();
      const replyLang = turnLang !== 'en' ? `\n\nReply in ${turnLang}.` : '';
      const history: VoiceChatMessage[] = [
        {
          role: 'system',
          content:
            deps.config.voiceStyle +
            replyLang +
            (ctx.instructions ? `\n\nAdditional instructions:\n${ctx.instructions}` : ''),
        },
        ...ctx.turns.map((turn) => ({ role: turn.role, content: turn.text }) as VoiceChatMessage),
        { role: 'user', content: text },
      ];

      // aura is English-only: non-English turns are synthesized through the
      // same provider ladder as read-aloud and pushed as playback PCM, so the
      // reply sounds the same on every device. Captions still stream.
      const speakSentence = (sentence: string) => {
        spokenSentences += (spokenSentences ? ' ' : '') + sentence;
        if (state() === 'thinking') {
          box.value = 'speaking';
          send(ws, { type: 'state', state: 'speaking' });
        }
        if (turnLang === 'en') {
          if (!tts?.usable) {
            tts = openTts(voice?.id);
          }
          tts.speak(sentence);
          return;
        }
        speechQueue = speechQueue.then(async () => {
          if (closed || turnInterrupted || (!deps.synthesize && !deps.bhashiniTts)) {
            return;
          }
          try {
            let audio: { buffer: Buffer; mime: string } | null = null;
            if (deps.synthesize) {
              audio = await deps.synthesize(sentence, turnLang);
            } else if (deps.bhashiniTts) {
              const result = await deps.bhashiniTts({ text: sentence, language: turnLang });
              if (result.ok) {
                audio = { buffer: result.buffer, mime: result.mime };
              } else {
                throw new Error(result.message);
              }
            }
            if (!audio) {
              return;
            }
            const pcm = toPlaybackPcm(audio.buffer);
            if (pcm && !closed && !turnInterrupted && state() === 'speaking') {
              lastTtsAudio = now();
              ws.send(pcm);
            }
          } catch (err) {
            log('warn', 'voice tts failed', {
              userId: uid,
              lang: turnLang,
              error: (err as Error).message,
            });
          }
        });
      };

      abort = new AbortController();
      turnInterrupted = false;
      try {
        const full = await chat({
          baseUrl: deps.llm.baseUrl,
          apiKey: deps.llm.apiKey,
          model: deps.config.llmModel,
          messages: history,
          maxTokens: deps.config.maxTokens,
          temperature: deps.config.temperature,
          signal: abort.signal,
          onDelta: (delta) => {
            for (const sentence of splitter.push(delta)) {
              speakSentence(sentence);
            }
          },
        });
        if (closed || turnInterrupted) {
          // The interrupt (or disconnect) already persisted the truncated
          // turn and notified the client; the aborted stream resolves late.
          return;
        }
        // Short replies often arrive as one delta after the splitter's ender
        // regex (no trailing whitespace) — the tail must be spoken too, or
        // the user gets a silent reply.
        const tail = splitter.tail();
        if (tail) {
          speakSentence(tail);
        }
        await finishTurn(full.trim() || spokenSentences.trim());
        // Non-English audio is synthesized asynchronously; let it drain before
        // the detector starts its post-speech countdown.
        await speechQueue;
        // The drain detector (silence interval) flips back to listening once
        // the last audio frame has been consumed.
        llmDoneAt = now();
      } catch (err) {
        if (closed || turnInterrupted) {
          return;
        }
        log('error', 'voice llm failed', { userId: uid, error: (err as Error).message });
        await persistAssistant(spokenSentences.trim());
        send(ws, { type: 'error', code: 'server', message: 'The voice reply failed' });
        backToListening();
      } finally {
        abort = null;
      }
    }

    /** Persist the assistant turn and advance the chain anchor. */
    async function finishTurn(text: string) {
      if (!text) {
        return;
      }
      const messageId = await deps.store.saveTurn({
        userId: uid,
        conversationId: ctx.conversationId,
        parentMessageId: ctx.parentMessageId ?? null,
        role: 'assistant',
        text,
      });
      if (messageId) {
        ctx.parentMessageId = messageId;
      }
      ctx.turns.push({ role: 'user', text: currentUserText });
      ctx.turns.push({ role: 'assistant', text });
      if (ctx.turns.length > deps.config.maxContextTurns * 2) {
        ctx.turns.splice(0, ctx.turns.length - deps.config.maxContextTurns * 2);
      }
      currentUserText = '';
      send(ws, { type: 'assistant-transcript', text });
    }

    async function persistAssistant(text: string) {
      if (text) {
        await finishTurn(text);
      }
    }

    /** Client detected speech during playback: stop the reply, keep what was said. */
    function interrupt() {
      if (state() !== 'speaking' && state() !== 'thinking') {
        return;
      }
      // Only persist here when a live stream was cut: a drain-phase interrupt
      // (LLM already finished) would double-save what finishTurn already kept.
      const wasStreaming = abort != null;
      abort?.abort();
      abort = null;
      turnInterrupted = true;
      const kept = spokenSentences.trim();
      spokenSentences = '';
      if (kept && wasStreaming) {
        send(ws, { type: 'interrupted', text: kept });
        void deps.store
          .saveTurn({
            userId: uid,
            conversationId: ctx.conversationId,
            parentMessageId: ctx.parentMessageId ?? null,
            role: 'assistant',
            text: kept,
          })
          .then((messageId) => {
            if (messageId) {
              ctx.parentMessageId = messageId;
            }
            ctx.turns.push({ role: 'user', text: currentUserText });
            ctx.turns.push({ role: 'assistant', text: kept });
            if (ctx.turns.length > deps.config.maxContextTurns * 2) {
              ctx.turns.splice(0, ctx.turns.length - deps.config.maxContextTurns * 2);
            }
            currentUserText = '';
          });
      }
      backToListening();
    }

    function backToListening() {
      box.value = 'listening';
      send(ws, { type: 'state', state: 'listening' });
    }

    function send(socket: VoiceSocket, message: ServerVoiceMessage) {
      if (!closed) {
        socket.send(JSON.stringify(message));
      }
    }

    function close(reason = 'server closing') {
      if (closed) {
        return;
      }
      closed = true;
      sessions.delete(uid);
      clearInterval(meter);
      clearInterval(ping);
      clearInterval(silence);
      abort?.abort();
      // Wall-clock metering: bill the part-interval remainder since the last
      // tick, capped so a restart loop can't double-bill a full interval.
      const elapsed = Math.min(
        METER_INTERVAL_SECONDS,
        Math.max(0, Math.round((now() - meterAnchor) / 1000)),
      );
      if (elapsed > 0) {
        deps.addSeconds(uid, tier, elapsed);
      }
      try {
        stt?.close();
        tts?.close();
      } catch {
        /* sockets already gone */
      }
      try {
        ws.close(1000, reason);
      } catch {
        /* socket already gone */
      }
    }
  }
}
