import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import type {
  VoiceOptions,
  VoiceStatus,
  VoiceTranscript,
  VoiceTurnAttachment,
  VoiceTurnFn,
} from '~/components/Voice/types';
import type { AudioLevelSampler, VoiceActivityDetector } from '~/utils/voice';
import type { StreamingSpeechBuffer } from '~/hooks/Chat/diyaChatBridge';
import type { PlayingBuffer } from '~/utils/voice/output';
import {
  appendVoiceTranscriptAtom,
  resetVoiceSessionAtom,
  upsertVoiceTranscriptAtom,
  voiceBargeInAtom,
  voiceErrorAtom,
  voiceMicLevelAtom,
  voiceMutedAtom,
  voiceOutputLevelAtom,
  voiceStatusAtom,
  voiceTranscriptsAtom,
} from '~/components/Voice/atoms';
import {
  getFallbackPlayer,
  getPlaybackContext,
  playBuffer,
  primeOutput,
  readOutputLevel,
} from '~/utils/voice/output';
import {
  createVoiceActivityDetector,
  createWebAudioVadSampler,
  isDiyaVoiceSupported,
} from '~/utils/voice';
import {
  DIYA_CHAT_REPLY_TIMEOUT_MS,
  createStreamingSpeechBuffer,
} from '~/hooks/Chat/diyaChatBridge';
import { normalizeVoiceLang, synthesizeSpeech, transcribeAudio } from '~/components/Voice/audio';
import { DiyaTurnError, getOrbContextToken, setOrbContextToken } from '~/components/Voice/api';
import { chunkForSpeech as chunkTextForSpeech } from '~/components/Chat/Input/Voice/speech';
import { announceDiyaOpen, setDiyaSessionActive } from '~/components/Voice/events';
import { VoiceQuotaError } from '~/components/Voice/audio';
import { VOICE_LABELS } from '~/components/Voice/labels';
import { mapMicError } from '~/utils/voice/devices';

/** Default turn timeout: aligned with `diya.clientTurnTimeoutMs` / V2 chat bridge (180s). */
export const DIYA_TURN_TIMEOUT_MS = DIYA_CHAT_REPLY_TIMEOUT_MS;

export type DiyaVoiceHookOptions = VoiceOptions & {
  /** Optional per-session override for the turn timeout (ms). */
  turnTimeoutMs?: number;
};

/** The session surface returned by {@link useDiyaVoice}. */
export interface UseDiyaVoiceResult {
  status: VoiceStatus;
  /** `true` when a session can run in this environment. */
  supported: boolean;
  muted: boolean;
  /** `true` right after the user barges in on the assistant. */
  bargeIn: boolean;
  transcripts: VoiceTranscript[];
  error: string | null;
  /** True while the last failed turn can be retried without leaving the call. */
  canRetryTurn: boolean;
  start: () => Promise<void>;
  stop: () => void;
  /** Starts when idle, stops while active. */
  toggle: () => void;
  setMuted: (muted: boolean) => void;
  /** Cancels the current turn or speech immediately. */
  interrupt: () => void;
  /** Re-runs the last failed turn while the session is still live. */
  retryTurn: () => void;
  /** Clears the transcript and starts a fresh session. */
  newSession: () => void;
  /** Ends the current recording segment (push-to-talk release) without ending the session. */
  endUtterance: () => void;
}

const DEFAULT_TICK_MS = 100;
const ACTIVE_STATUSES: readonly VoiceStatus[] = [
  'connecting',
  'listening',
  'thinking',
  'speaking',
  'muted',
];
/** How many settled turns are echoed back for context. */
const HISTORY_TURNS = 12;
/** Guard against one endless recording (e.g. a stuck VAD). */
const MAX_UTTERANCE_MS = 45000;
/** Legacy local constant retained for tests; the turn timeout is DIYA_TURN_TIMEOUT_MS. */
const TURN_TIMEOUT_MS = DIYA_TURN_TIMEOUT_MS;
/** Recordings shorter than this are noise, not speech. */
const MIN_UTTERANCE_MS = 250;
/** Rejects clicks and single-sample spikes before a recording starts. */
const MIN_SPEECH_MS = 250;
/** Level that counts as the user talking over Diya. */
const BARGE_IN_LEVEL = 0.7;
/** Sustained ticks needed to interrupt; ~500ms at the 100ms tick. */
const BARGE_IN_TICKS = 5;

function isActive(status: VoiceStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}

/** How microphone capture ended; `unavailable` degrades without VAD, the rest decide the session. */
type CaptureOutcome =
  | 'unavailable'
  | 'ok'
  | 'denied'
  | 'inUse'
  | 'overconstrained'
  | 'notFound'
  | 'failed';

function captureErrorLabel(outcome: CaptureOutcome): string {
  switch (outcome) {
    case 'denied':
      return VOICE_LABELS.micPermissionDenied;
    case 'inUse':
      return VOICE_LABELS.micInUse;
    case 'overconstrained':
      return VOICE_LABELS.micOverconstrained;
    case 'notFound':
      return VOICE_LABELS.micUnavailable;
    default:
      return VOICE_LABELS.micUnavailable;
  }
}

function turnErrorLabel(caught: unknown): string {
  if (caught instanceof DiyaTurnError) {
    switch (caught.code) {
      case 'unavailable':
        return VOICE_LABELS.turnUnavailable;
      case 'denied':
        return VOICE_LABELS.turnDenied;
      case 'invalid':
        return VOICE_LABELS.turnInvalid;
      case 'quota':
        return VOICE_LABELS.quotaReached;
      case 'rate':
        return VOICE_LABELS.turnRateLimited;
      default:
        return VOICE_LABELS.turnUpstream;
    }
  }
  return VOICE_LABELS.errorDescription;
}

/** Prefers opus/webm and falls back to whatever the browser supports. */
function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') {
    return undefined;
  }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(candidate)
    ) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Diya Orb session.
 *
 * Audio never touches device speech engines: the microphone is recorded and
 * sent to our Whisper endpoint (auto language), and replies are synthesized by
 * our server (one fixed female voice per language) and played back as audio
 * files. Capture is VAD-segmented and stays alive for the whole session, so
 * there is no restart dead-zone after a reply; the same VAD cancels playback
 * on barge-in and immediately records the interruption.
 */
export function useDiyaVoice(options: DiyaVoiceHookOptions = {}): UseDiyaVoiceResult {
  const {
    turn: injectedTurn,
    stream: textStream,
    language: pinnedLanguage,
    vad,
    tickMs = DEFAULT_TICK_MS,
    autoStart = false,
    onTranscript,
    token,
    captureTurnAttachment,
    audioDeviceId,
    turnTimeoutMs,
  } = options;

  const status = useAtomValue(voiceStatusAtom);
  const muted = useAtomValue(voiceMutedAtom);
  const bargeIn = useAtomValue(voiceBargeInAtom);
  const transcripts = useAtomValue(voiceTranscriptsAtom);
  const error = useAtomValue(voiceErrorAtom);

  const jotaiStore = useStore();
  const turnTimeoutRef = useRef(turnTimeoutMs ?? TURN_TIMEOUT_MS);
  turnTimeoutRef.current =
    typeof turnTimeoutMs === 'number' && Number.isFinite(turnTimeoutMs) && turnTimeoutMs > 0
      ? turnTimeoutMs
      : TURN_TIMEOUT_MS;

  const setStatus = useSetAtom(voiceStatusAtom);
  const setMutedAtom = useSetAtom(voiceMutedAtom);
  const setBargeIn = useSetAtom(voiceBargeInAtom);
  const setMicLevel = useSetAtom(voiceMicLevelAtom);
  const setOutputLevel = useSetAtom(voiceOutputLevelAtom);
  const setError = useSetAtom(voiceErrorAtom);
  const upsertTranscript = useSetAtom(upsertVoiceTranscriptAtom);
  const appendTranscript = useSetAtom(appendVoiceTranscriptAtom);
  const reset = useSetAtom(resetVoiceSessionAtom);

  const samplerRef = useRef<AudioLevelSampler | null>(null);
  const detectorRef = useRef<VoiceActivityDetector | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recordingStartedAtRef = useRef(0);
  const utteranceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const turnControllerRef = useRef<AbortController | null>(null);
  const lastFailedTurnRef = useRef<{
    text: string;
    attachment?: VoiceTurnAttachment | null;
  } | null>(null);
  const [canRetryTurn, setCanRetryTurn] = useState(false);
  const trackEndedRef = useRef<(() => void) | null>(null);
  const deviceIdRef = useRef(audioDeviceId);
  deviceIdRef.current = audioDeviceId;
  const prevDeviceIdRef = useRef(audioDeviceId);

  const speakingRef = useRef(false);
  /** Incremented on every cancel so a stale sentence loop stops. */
  const speakTokenRef = useRef(0);
  /** Pending synthesized-text pieces for the active turn (streamed or final). */
  const speechQueueRef = useRef<string[]>([]);
  /** True once no more pieces can arrive for the current speech run. */
  const speechClosedRef = useRef(true);
  const speechLoopActiveRef = useRef(false);
  const speechFailedRef = useRef(false);
  /** True while a turn is streaming assistant deltas that may be spoken. */
  const speechTurnActiveRef = useRef(false);
  const streamBufferRef = useRef<StreamingSpeechBuffer | null>(null);
  if (streamBufferRef.current == null) {
    streamBufferRef.current = createStreamingSpeechBuffer();
  }
  /** One element for the whole session: unlocking it once inside the tap keeps
   *  every later play() allowed on iOS and Android PWAs. */
  const playerRef = useRef<HTMLAudioElement | null>(null);
  /** Resolves the sentence currently waiting on playback (cancel path). */
  const releasePlaybackRef = useRef<(() => void) | null>(null);
  /** The Web Audio source currently playing, when that path is in use. */
  const playingRef = useRef<PlayingBuffer | null>(null);
  /** Consecutive loud samples while Diya speaks; her own voice must not count. */
  const bargeStreakRef = useRef(0);
  const stoppedRef = useRef(false);
  const mutedRef = useRef(muted);
  const statusRef = useRef<VoiceStatus>(status);
  const supportRef = useRef(false);
  const autoStartRef = useRef(autoStart);
  const onTranscriptRef = useRef(onTranscript);
  const turnRef = useRef<VoiceTurnFn | undefined>(injectedTurn);
  const captureAttachmentRef = useRef(captureTurnAttachment);
  captureAttachmentRef.current = captureTurnAttachment;
  const vadRef = useRef(vad);
  const tickMsRef = useRef(tickMs);
  const tokenRef = useRef(token);
  /** Server-signed orb context from the latest /stt turn, passed to /tts. */
  const orbContextTokenRef = useRef<string | null>(null);
  const transcriptsRef = useRef<VoiceTranscript[]>(transcripts);
  const startRef = useRef<() => Promise<void>>(async () => undefined);
  /** Language detected by the last transcription; used when the reply text is Latin. */
  const sessionLangRef = useRef(pinnedLanguage || 'en');
  const pinnedLanguageRef = useRef(pinnedLanguage);
  pinnedLanguageRef.current = pinnedLanguage;

  statusRef.current = status;
  mutedRef.current = muted;
  onTranscriptRef.current = onTranscript;
  turnRef.current = injectedTurn;
  vadRef.current = vad;
  tickMsRef.current = tickMs;
  tokenRef.current = token;
  transcriptsRef.current = transcripts;

  const supported = useMemo(() => isDiyaVoiceSupported(), []);
  supportRef.current = supported;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearUtteranceTimer = useCallback(() => {
    if (utteranceTimerRef.current !== null) {
      clearTimeout(utteranceTimerRef.current);
      utteranceTimerRef.current = null;
    }
  }, []);

  /**
   * Unlocks media output inside the tap gesture: resumes the shared Web Audio
   * context (the path that survives the iOS ringer switch) and unlocks the
   * element fallback. Safe to call more than once.
   */
  const primePlayer = useCallback(() => {
    primeOutput();
    const fallback = getFallbackPlayer();
    if (fallback != null) {
      playerRef.current = fallback;
    }
    return playerRef.current;
  }, []);

  /** Returns the orb to listening; every exit path of a reply goes through it. */
  const finishSpeaking = useCallback(() => {
    speakingRef.current = false;
    releasePlaybackRef.current = null;
    setOutputLevel(0);
    if (!stoppedRef.current) {
      setBargeIn(false);
      setStatus(mutedRef.current ? 'muted' : 'listening');
    }
  }, [setBargeIn, setOutputLevel, setStatus]);

  /** Stops audio playback and aborts any in-flight turn. */
  const cancelPlayback = useCallback(() => {
    turnControllerRef.current?.abort();
    turnControllerRef.current = null;
    speakingRef.current = false;
    bargeStreakRef.current = 0;
    setOutputLevel(0);
    // Bumping the token stops a sentence loop that is between chunks, so the
    // rest of the reply cannot play over the user who just interrupted.
    speakTokenRef.current += 1;
    speechQueueRef.current = [];
    speechClosedRef.current = true;
    speechTurnActiveRef.current = false;
    streamBufferRef.current?.reset();
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        /* already released */
      }
      audioRef.current = null;
    }
    // Resolve the awaited playback promise; pause alone no longer does it.
    releasePlaybackRef.current?.();
    releasePlaybackRef.current = null;
    // Web Audio path: stop the source and settle its promise.
    playingRef.current?.stop();
    playingRef.current = null;
  }, [setOutputLevel]);

  const teardownCapture = useCallback(() => {
    clearTimer();
    clearUtteranceTimer();
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        /* already stopped */
      }
    }
    recorderChunksRef.current = [];
    samplerRef.current?.dispose();
    samplerRef.current = null;
    detectorRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    const ended = trackEndedRef.current;
    trackEndedRef.current = null;
    if (stream != null && ended != null) {
      stream.getTracks().forEach((track) => {
        try {
          if (typeof track.removeEventListener === 'function') {
            track.removeEventListener('ended', ended);
          }
        } catch {
          /* already released */
        }
      });
    }
    stream?.getTracks().forEach((track) => track.stop());
    setMicLevel(0);
    setOutputLevel(0);
  }, [clearTimer, clearUtteranceTimer, setMicLevel, setOutputLevel]);

  const teardown = useCallback(() => {
    stoppedRef.current = true;
    cancelPlayback();
    // Keep the element (its unlock survives), just release the source.
    const player = playerRef.current;
    if (player != null) {
      try {
        player.pause();
        player.removeAttribute('src');
      } catch {
        /* already released */
      }
    }
    teardownCapture();
  }, [cancelPlayback, teardownCapture]);

  const clearStreamingAssistant = useCallback(() => {
    const current = jotaiStore.get(voiceTranscriptsAtom);
    const next = current.filter(
      (line) =>
        !(line.role === 'assistant' && !line.final && line.id.startsWith('chat-assistant-')),
    );
    if (next.length !== current.length) {
      jotaiStore.set(voiceTranscriptsAtom, next);
    }
  }, [jotaiStore]);

  const handleTurn = useCallback(
    async (text: string, attachment?: VoiceTurnAttachment | null) => {
      const turnFn = turnRef.current;
      const controller = new AbortController();
      turnControllerRef.current = controller;
      // A turn that never answers must not leave the orb thinking forever.
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, turnTimeoutRef.current);
      // Fresh speech queue + streaming buffer for this turn.
      speechQueueRef.current = [];
      speechClosedRef.current = false;
      speechFailedRef.current = false;
      speechTurnActiveRef.current = true;
      streamBufferRef.current?.reset();
      // Mic off while Diya thinks and speaks; the VAD stays on for barge-in.
      stopRecordingRef.current();
      if (!mutedRef.current) {
        setStatus('thinking');
      }
      try {
        const reply = turnFn
          ? await turnFn(
              text,
              transcriptsRef.current
                .filter(
                  (line) => line.final && !line.id.startsWith('chat-tool-') && !line.hitlPrompt,
                )
                .slice(-HISTORY_TURNS)
                .map((line) => ({ role: line.role, content: line.text })),
              controller.signal,
              sessionLangRef.current,
              attachment ?? undefined,
            )
          : await Promise.reject(new DiyaTurnError('unavailable'));
        clearTimeout(timeout);
        if (controller.signal.aborted || stoppedRef.current) {
          cancelPlayback();
          clearStreamingAssistant();
          if (timedOut) {
            clearStreamingAssistant();
            setError(VOICE_LABELS.turnTimeout);
            if (!mutedRef.current) {
              setStatus('listening');
            }
          }
          return;
        }
        turnControllerRef.current = null;
        const current = jotaiStore.get(voiceTranscriptsAtom);
        const streaming = [...current]
          .reverse()
          .find(
            (line) =>
              line.role === 'assistant' &&
              line.id.startsWith('chat-assistant-') &&
              line.text === reply,
          );
        let transcript: VoiceTranscript;
        if (streaming != null) {
          transcript = streaming.final
            ? streaming
            : { ...streaming, text: reply, final: true, at: Date.now() };
          const withoutStreaming = current.filter((line) => line.id !== streaming.id);
          jotaiStore.set(voiceTranscriptsAtom, [...withoutStreaming, transcript]);
        } else {
          transcript = {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            text: reply,
            final: true,
            at: Date.now(),
          };
          appendTranscript(transcript);
        }
        onTranscriptRef.current?.(transcript);
        lastFailedTurnRef.current = null;
        setCanRetryTurn(false);
        setError(null);
        finishStreamedSpeechRef.current(reply);
      } catch (caught) {
        clearTimeout(timeout);
        if (controller.signal.aborted || stoppedRef.current) {
          cancelPlayback();
          clearStreamingAssistant();
          if (timedOut && !stoppedRef.current) {
            lastFailedTurnRef.current = { text, attachment };
            setCanRetryTurn(true);
            setError(VOICE_LABELS.turnTimeout);
            if (!mutedRef.current) {
              setStatus('listening');
            }
          }
          return;
        }
        turnControllerRef.current = null;
        cancelPlayback();
        clearStreamingAssistant();
        if (caught instanceof DiyaTurnError && caught.code === 'quota') {
          // Daily minutes exhausted (429): end the session cleanly.
          teardown();
          setError(VOICE_LABELS.quotaReached);
          setStatus('error');
          return;
        }
        // A failed turn is not fatal: surface it, allow retry and give the floor back.
        lastFailedTurnRef.current = { text, attachment };
        setCanRetryTurn(true);
        setError(turnErrorLabel(caught));
        if (!mutedRef.current) {
          setStatus('listening');
        }
      }
    },
    [
      appendTranscript,
      cancelPlayback,
      clearStreamingAssistant,
      jotaiStore,
      setError,
      setStatus,
      teardown,
    ],
  );

  /** Sends one recorded utterance to the server for transcription, then the turn. */
  const submitRecording = useCallback(
    async (blob: Blob, durationMs: number) => {
      if (stoppedRef.current || mutedRef.current) {
        return;
      }
      if (durationMs < MIN_UTTERANCE_MS || blob.size < 800) {
        return;
      }
      try {
        const { text, language, voiceContextToken } = await transcribeAudio(
          blob,
          tokenRef.current,
          pinnedLanguageRef.current || undefined,
          'orb',
        );
        if (!text || stoppedRef.current) {
          return;
        }
        if (voiceContextToken) {
          orbContextTokenRef.current = voiceContextToken;
          setOrbContextToken(voiceContextToken);
        }
        if (pinnedLanguageRef.current) {
          // A pinned language is the user's answer to Whisper's confusion;
          // never let a detection override it.
          sessionLangRef.current = pinnedLanguageRef.current;
        } else if (language) {
          // A code we cannot speak (Whisper sometimes reports Russian for
          // Indic speech) must not become the session's language.
          const detected = normalizeVoiceLang(language);
          if (detected) {
            sessionLangRef.current = detected;
          }
        }
        const attachment = captureAttachmentRef.current?.() ?? null;
        const visual =
          attachment != null && attachment.frames.length > 0
            ? {
                sources: attachment.sources,
                frames: attachment.frames.length,
                thumbnail: attachment.frames[0]?.image,
              }
            : undefined;
        const transcript: VoiceTranscript = {
          id: `u-${Date.now()}`,
          role: 'user',
          text,
          final: true,
          at: Date.now(),
          ...(visual ? { visual } : {}),
        };
        upsertTranscript(transcript);
        onTranscriptRef.current?.(transcript);
        void handleTurn(text, attachment);
      } catch (caught) {
        if (!stoppedRef.current) {
          if (caught instanceof VoiceQuotaError) {
            // Quota is terminal for today: release the mic and end cleanly.
            teardown();
            setError(VOICE_LABELS.quotaReached);
            setStatus('error');
          } else {
            setError(VOICE_LABELS.errorDescription);
          }
        }
      }
    },
    [handleTurn, setError, setStatus, teardown, upsertTranscript],
  );

  /** Starts a fresh recording segment (no-op while one is running). */
  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || stoppedRef.current || mutedRef.current) {
      return;
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      return;
    }
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType: pickRecorderMime(),
        /** Pinned so the server's bytes->seconds charge matches reality. */
        audioBitsPerSecond: 32000,
      });
      recorderChunksRef.current = [];
      recordingStartedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recorderChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const duration = Date.now() - recordingStartedAtRef.current;
        const chunks = recorderChunksRef.current;
        recorderChunksRef.current = [];
        recorderRef.current = null;
        if (chunks.length === 0) {
          return;
        }
        const blob = new Blob(chunks, { type: chunks[0].type || 'audio/webm' });
        void submitRecording(blob, duration);
      };
      recorder.start();
      recorderRef.current = recorder;
      clearUtteranceTimer();
      utteranceTimerRef.current = setTimeout(() => {
        stopRecordingRef.current();
      }, MAX_UTTERANCE_MS);
    } catch {
      /* recorder unavailable - the session keeps running without input */
    }
  }, [clearUtteranceTimer, submitRecording]);

  /** Ends the current segment; `onstop` submits it. */
  const stopRecording = useCallback(() => {
    clearUtteranceTimer();
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') {
      return;
    }
    try {
      recorder.stop();
    } catch {
      recorderRef.current = null;
    }
  }, [clearUtteranceTimer]);

  const startRecordingRef = useRef(startRecording);
  const stopRecordingRef = useRef(stopRecording);
  startRecordingRef.current = startRecording;
  stopRecordingRef.current = stopRecording;

  /** Drains the speech queue, pausing between pieces while a reply still streams. */
  const pumpSpeech = useCallback(async () => {
    if (speechLoopActiveRef.current) {
      return;
    }
    speechLoopActiveRef.current = true;
    // The server resolves the final voice from the text's script, so the
    // session language is a better hint than a client-side script guess that
    // cannot tell Marathi from Hindi.
    const lang = pinnedLanguageRef.current || sessionLangRef.current;
    const token = speakTokenRef.current;
    // Muting the microphone must never cancel Diya's speech playback.
    const cancelled = () => stoppedRef.current || speakTokenRef.current !== token;
    const player = primePlayer();
    let failed = false;
    let quotaHit = false;
    try {
      if (speechQueueRef.current.length > 0 && !cancelled()) {
        setStatus('speaking');
      }
      while (true) {
        if (cancelled()) {
          speechQueueRef.current = [];
          speechClosedRef.current = true;
          break;
        }
        const piece = speechQueueRef.current.shift();
        if (piece === undefined) {
          if (!speechClosedRef.current) {
            // Reply still streaming: wait for the next sentence to arrive.
            return;
          }
          break;
        }
        let blob: Blob;
        try {
          blob = await synthesizeSpeech(
            piece,
            lang,
            tokenRef.current,
            'orb',
            getOrbContextToken() ?? orbContextTokenRef.current,
          );
        } catch (caught) {
          // A dead provider must not be retried sentence by sentence, and it
          // must not look like success: surface it instead of staying silent.
          quotaHit = caught instanceof VoiceQuotaError;
          failed = true;
          break;
        }
        if (cancelled()) {
          speechQueueRef.current = [];
          speechClosedRef.current = true;
          break;
        }
        // Web Audio first: it survives the iOS ringer switch and gives this
        // sentence its own source, so a later reply cannot steal it.
        const ctx = getPlaybackContext();
        if (ctx != null) {
          try {
            const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
            if (cancelled()) {
              speechQueueRef.current = [];
              speechClosedRef.current = true;
              break;
            }
            const playing = playBuffer(decoded);
            if (playing != null) {
              playingRef.current = playing;
              speakingRef.current = true;
              await playing.done;
              if (playingRef.current === playing) {
                playingRef.current = null;
              }
              if (cancelled()) {
                speechQueueRef.current = [];
                speechClosedRef.current = true;
                break;
              }
              continue;
            }
          } catch {
            /* undecodable in this browser - fall through to the element */
          }
        }
        if (cancelled()) {
          speechQueueRef.current = [];
          speechClosedRef.current = true;
          break;
        }
        if (player == null) {
          // No Web Audio and no element: nothing can play this reply.
          failed = true;
          break;
        }
        const url = URL.createObjectURL(blob);
        audioRef.current = player;
        speakingRef.current = true;
        await new Promise<void>((resolve) => {
          const release = () => {
            if (releasePlaybackRef.current === release) {
              releasePlaybackRef.current = null;
            }
            URL.revokeObjectURL(url);
            resolve();
          };
          releasePlaybackRef.current = release;
          player.onended = release;
          player.onerror = release;
          player.muted = false;
          player.src = url;
          void player.play().catch(() => {
            // Autoplay refusal (or a codec problem) is a real failure.
            failed = true;
            release();
          });
        });
        if (audioRef.current === player) {
          audioRef.current = null;
        }
        if (cancelled()) {
          speechQueueRef.current = [];
          speechClosedRef.current = true;
          break;
        }
        if (failed) {
          break;
        }
      }
    } finally {
      speechLoopActiveRef.current = false;
    }
    if (cancelled()) {
      finishSpeaking();
      return;
    }
    if (quotaHit) {
      speechFailedRef.current = true;
      speechQueueRef.current = [];
      speechClosedRef.current = true;
      teardown();
      setError(VOICE_LABELS.quotaReached);
      setStatus('error');
      return;
    }
    if (failed) {
      speechFailedRef.current = true;
      speechQueueRef.current = [];
      speechClosedRef.current = true;
      setError(VOICE_LABELS.speakFailed);
      finishSpeaking();
      return;
    }
    finishSpeaking();
  }, [finishSpeaking, primePlayer, setError, setStatus, teardown]);

  const enqueueSpeech = useCallback(
    (pieces: string[]) => {
      if (speechFailedRef.current) {
        return;
      }
      const chunks: string[] = [];
      for (const piece of pieces) {
        for (const chunk of chunkTextForSpeech(piece)) {
          chunks.push(chunk);
        }
      }
      if (chunks.length === 0) {
        return;
      }
      speechQueueRef.current.push(...chunks);
      void pumpSpeech();
    },
    [pumpSpeech],
  );

  /** Synthesizes and plays a complete (non-streamed) reply in the fixed voice. */
  const speak = useCallback(
    async (text: string) => {
      if (stoppedRef.current) {
        return;
      }
      speechFailedRef.current = false;
      const chunks = chunkTextForSpeech(text);
      const pieces = chunks.length > 0 ? chunks : [text];
      speechQueueRef.current = [...pieces];
      speechClosedRef.current = true;
      await pumpSpeech();
    },
    [pumpSpeech],
  );

  const speakRef = useRef(speak);
  speakRef.current = speak;

  /** Reconciles the final reply with any sentences already spoken while streaming. */
  const finishStreamedSpeech = useCallback(
    (finalText: string) => {
      speechTurnActiveRef.current = false;
      const buffer = streamBufferRef.current;
      const streamed = buffer?.hasInput() ?? false;
      speechClosedRef.current = true;
      if (!streamed) {
        buffer?.reset();
        void speak(finalText);
        return;
      }
      const tail = buffer?.finish(finalText) ?? [];
      buffer?.reset();
      if (tail.length > 0) {
        enqueueSpeech(tail);
        return;
      }
      if (!speechLoopActiveRef.current) {
        finishSpeaking();
      }
    },
    [enqueueSpeech, finishSpeaking, speak],
  );

  const finishStreamedSpeechRef = useRef(finishStreamedSpeech);
  finishStreamedSpeechRef.current = finishStreamedSpeech;

  useEffect(() => {
    if (textStream == null) {
      return undefined;
    }
    return textStream.subscribe((delta) => {
      if (!speechTurnActiveRef.current) {
        return;
      }
      const pieces = streamBufferRef.current?.push(delta) ?? [];
      if (pieces.length > 0) {
        enqueueSpeech(pieces);
      }
    });
  }, [enqueueSpeech, textStream]);

  const startCapture = useCallback(async (): Promise<CaptureOutcome> => {
    const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (mediaDevices == null || typeof mediaDevices.getUserMedia !== 'function') {
      return 'unavailable';
    }
    let stream: MediaStream;
    try {
      const deviceId = deviceIdRef.current;
      // Echo cancellation keeps Diya's own voice out of the VAD, so only the
      // user's speech counts as barge-in.
      stream = await mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
        video: false,
      });
    } catch (caught) {
      streamRef.current = null;
      return mapMicError(caught);
    }
    if (stoppedRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return 'ok';
    }
    streamRef.current = stream;
    // Track-ended: device unplugged or OS revoked the mic. End cleanly instead
    // of sitting on a dead stream.
    const handleTrackEnded = () => {
      if (stoppedRef.current || streamRef.current !== stream) {
        return;
      }
      teardownCapture();
      setBargeIn(false);
      setError(VOICE_LABELS.micDisconnected);
      setStatus('error');
    };
    trackEndedRef.current = handleTrackEnded;
    stream.getTracks().forEach((track) => {
      try {
        if (typeof track.addEventListener === 'function') {
          track.addEventListener('ended', handleTrackEnded);
        }
      } catch {
        /* older track implementations */
      }
    });
    const handle = createWebAudioVadSampler(stream);
    if (handle == null) {
      // No analyser means no way to know when the user speaks, so the session
      // would sit "listening" forever. Fail loudly instead of pretending.
      return 'failed';
    }
    samplerRef.current = handle.sampler;
    detectorRef.current = createVoiceActivityDetector({
      minSpeechMs: MIN_SPEECH_MS,
      ...vadRef.current,
    });
    timerRef.current = setInterval(() => {
      const sampler = samplerRef.current;
      const detector = detectorRef.current;
      if (sampler == null || detector == null) {
        return;
      }
      if (mutedRef.current) {
        setMicLevel(0);
        setOutputLevel(speakingRef.current ? readOutputLevel() : 0);
        return;
      }
      const level = sampler.sample();
      setMicLevel(level);
      setOutputLevel(speakingRef.current ? readOutputLevel() : 0);
      const transition = detector.push(level);

      // While Diya holds the floor, only sustained loud input interrupts. A
      // single 100ms window (speaker bleed of her own voice, a click, a cough)
      // must not cut her off, and no recording starts until she is done.
      if (speakingRef.current || turnControllerRef.current !== null) {
        bargeStreakRef.current = level > BARGE_IN_LEVEL ? bargeStreakRef.current + 1 : 0;
        if (bargeStreakRef.current >= BARGE_IN_TICKS) {
          bargeStreakRef.current = 0;
          cancelPlayback();
          setBargeIn(true);
          setStatus('listening');
          startRecordingRef.current();
        }
        return;
      }

      bargeStreakRef.current = 0;
      if (transition === 'speech-start') {
        startRecordingRef.current();
      } else if (transition === 'speech-end') {
        setBargeIn(false);
        stopRecordingRef.current();
      }
    }, tickMsRef.current);
    return 'ok';
  }, [
    cancelPlayback,
    setBargeIn,
    setError,
    setMicLevel,
    setOutputLevel,
    setStatus,
    teardownCapture,
  ]);

  const start = useCallback(async () => {
    if (!supportRef.current) {
      setStatus('unsupported');
      return;
    }
    if (isActive(statusRef.current)) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError(VOICE_LABELS.offlineError);
      setStatus('offline');
      return;
    }

    // Any voice entry claims the mic from dictation before capture begins.
    announceDiyaOpen();
    setStatus('connecting');
    setError(null);
    setBargeIn(false);
    lastFailedTurnRef.current = null;
    setCanRetryTurn(false);
    stoppedRef.current = false;
    bargeStreakRef.current = 0;
    // Must happen inside the tap, before the first await, or mobile browsers
    // refuse every later play() for this session.
    primePlayer();

    const capture = await startCapture();
    if (stoppedRef.current) {
      return;
    }
    if (capture !== 'ok' && capture !== 'unavailable') {
      teardownCapture();
      setError(captureErrorLabel(capture));
      setStatus('error');
      return;
    }
    setStatus(mutedRef.current ? 'muted' : 'listening');
  }, [primePlayer, setBargeIn, setError, setStatus, startCapture, teardownCapture]);

  startRef.current = start;

  const stop = useCallback(() => {
    teardown();
    setBargeIn(false);
    setStatus('idle');
  }, [setStatus, setBargeIn, teardown]);

  const toggle = useCallback(() => {
    if (isActive(statusRef.current)) {
      stop();
    } else {
      void start();
    }
  }, [start, stop]);

  const applyMute = useCallback(
    (next: boolean) => {
      setMutedAtom(next);
      mutedRef.current = next;
      const current = statusRef.current;
      if (next) {
        setMicLevel(0);
        stopRecordingRef.current();
        if (current === 'listening' || current === 'speaking' || current === 'thinking') {
          setStatus('muted');
        }
        return;
      }
      if (current === 'muted') {
        setStatus(speakingRef.current ? 'speaking' : 'listening');
      }
    },
    [setMicLevel, setMutedAtom, setStatus],
  );

  const interrupt = useCallback(() => {
    cancelPlayback();
    setBargeIn(true);
    if (statusRef.current === 'speaking' || statusRef.current === 'thinking') {
      setStatus('listening');
    }
    startRecordingRef.current();
  }, [cancelPlayback, setBargeIn, setStatus]);

  const retryTurn = useCallback(() => {
    const failed = lastFailedTurnRef.current;
    if (failed == null || !isActive(statusRef.current)) {
      return;
    }
    lastFailedTurnRef.current = null;
    setCanRetryTurn(false);
    setError(null);
    void handleTurn(failed.text, failed.attachment ?? null);
  }, [handleTurn, setError]);

  const newSession = useCallback(() => {
    teardown();
    setBargeIn(false);
    setError(null);
    orbContextTokenRef.current = null;
    setOrbContextToken(null);
    lastFailedTurnRef.current = null;
    setCanRetryTurn(false);
    reset();
    void startRef.current();
  }, [reset, setBargeIn, setError, teardown]);

  /** Push-to-talk release ends the utterance segment, not the whole session. */
  const endUtterance = useCallback(() => {
    stopRecordingRef.current();
  }, []);

  // Keep the page-level flag in sync so chat autoplay yields while Diya talks.
  useEffect(() => {
    setDiyaSessionActive(isActive(status));
    return () => setDiyaSessionActive(false);
  }, [status]);

  useEffect(() => {
    if (!supported) {
      setStatus('unsupported');
      return;
    }
    if (autoStartRef.current) {
      void startRef.current();
    }
  }, [supported, setStatus]);

  // Backgrounding the PWA must release the microphone: Android keeps the mic
  // indicator lit and iOS returns to a dead AudioContext, so the session is
  // ended and the user restarts it with a tap.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && isActive(statusRef.current)) {
        teardown();
        setBargeIn(false);
        setStatus('idle');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [setBargeIn, setStatus, teardown]);

  // Offline / online: fail closed when the network drops mid-session and
  // surface an explicit offline state instead of hanging in "thinking".
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOffline = () => {
      if (statusRef.current === 'unsupported') {
        return;
      }
      if (isActive(statusRef.current)) {
        teardown();
        setBargeIn(false);
      }
      setError(VOICE_LABELS.offlineError);
      setStatus('offline');
    };
    const handleOnline = () => {
      if (statusRef.current === 'offline') {
        setError(null);
        setStatus('idle');
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [setBargeIn, setError, setStatus, teardown]);

  // Page teardown (reload / PWA close) must release the mic and audio.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleUnload = () => teardown();
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [teardown]);

  // Changing the microphone while live restarts capture on the new device.
  useEffect(() => {
    if (prevDeviceIdRef.current === audioDeviceId) {
      return;
    }
    prevDeviceIdRef.current = audioDeviceId;
    if (isActive(statusRef.current)) {
      stop();
      void start();
    }
  }, [audioDeviceId, start, stop]);

  useEffect(() => {
    return () => {
      teardown();
      reset();
    };
  }, [reset, teardown]);

  return {
    status,
    supported,
    muted,
    bargeIn,
    transcripts,
    error,
    canRetryTurn,
    start,
    stop,
    toggle,
    setMuted: applyMute,
    interrupt,
    retryTurn,
    newSession,
    endUtterance,
  };
}

export default useDiyaVoice;
