import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import { Button } from '@librechat/client';
import { Provider, createStore, useAtomValue, useAtom } from 'jotai';
import {
  voiceCaptionsAtom,
  voiceErrorAtom,
  voiceMicLevelAtom,
  voiceMutedAtom,
  voiceRealtimeOpenAtom,
  voiceRemainingSecondsAtom,
  voiceSelectedVoiceAtom,
  voiceStatusAtom,
  voiceTranscriptsAtom,
  voiceVoicesAtom,
} from './atoms';
import {
  VoiceActionBar,
  VoiceErrorAlert,
  VoiceOrbStage,
  VoiceStatusPill,
  VoiceTranscript,
} from './VoiceVisuals';
import { CAPTURE_RATE, PLAYBACK_RATE, useVoiceRealtime } from '~/hooks/useVoiceRealtime';
import { VOICE_LABELS as L, formatVoiceLabel } from './labels';
import { VOICE_CONTROL_BUTTON_CLASSES } from './controlStyles';
import { primeAudio } from '~/utils/voice/primeAudio';
import { trapTabKey } from './focus';
import { cn } from '~/utils';

/**
 * Realtime voice overlay: the server cascade (streaming STT → LLM → streaming
 * TTS) behind one WebSocket. Mounted by the composer mic button; the session
 * lives only while the overlay is open. Voice ids stay generic — the server
 * delivers the catalog and consumes the chosen id without naming models.
 */

const HINTS = {
  idle: L.statusIdle,
  connecting: L.connectingHint,
  listening: L.listeningHint,
  thinking: L.statusThinking,
  speaking: L.speakingHint,
  muted: L.mutedHint,
  error: L.errorHint,
} as const;

function remainingLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return formatVoiceLabel('remaining', { time: m > 0 ? `${m}m ${s}s` : `${s}s` });
}

function SessionPanel({ onClose }: { onClose: () => void }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SessionAttempt
      key={attempt}
      onClose={onClose}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

function SessionAttempt({ onClose, onRetry }: { onClose: () => void; onRetry: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const session = useVoiceRealtime(onClose);
  const status = useAtomValue(voiceStatusAtom);
  const micLevel = useAtomValue(voiceMicLevelAtom);
  const muted = useAtomValue(voiceMutedAtom);
  const error = useAtomValue(voiceErrorAtom);
  const transcripts = useAtomValue(voiceTranscriptsAtom);
  const voices = useAtomValue(voiceVoicesAtom);
  const remaining = useAtomValue(voiceRemainingSecondsAtom);
  const [captions, setCaptions] = useAtom(voiceCaptionsAtom);
  const [selectedVoice, setSelectedVoice] = useAtom(voiceSelectedVoiceAtom);

  const showCaptions = captions && transcripts.length > 0;
  const remainingText = remainingLabel(remaining);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      if (previous?.isConnected) {
        previous.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      trapTabKey(event, dialogRef.current);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-primary/80 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] backdrop-blur-sm focus:outline-none"
      data-testid="voice-realtime-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={L.title}
    >
      <div className="flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border border-border-light bg-surface-primary p-5 text-text-primary shadow-lg sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="min-h-5 text-sm font-medium text-text-secondary">
            {status === 'connecting' && remaining === 0 ? '' : remainingText}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={session.end}
          >
            {L.endSession}
          </Button>
        </div>

        <div className="flex flex-col items-center gap-3 py-2">
          <VoiceStatusPill status={status} label={HINTS[status as keyof typeof HINTS] ?? ''} />
          <VoiceOrbStage
            status={status}
            micLevel={micLevel}
            onToggle={status === 'error' ? onRetry : session.end}
          />
        </div>

        {error != null ? (
          <VoiceErrorAlert
            error={error}
            testId="voice-realtime-error"
            onRetry={status === 'error' ? onRetry : undefined}
          />
        ) : null}

        {voices.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <label className="text-xs text-text-secondary" htmlFor="voice-picker">
              {L.voicePicker}
            </label>
            <select
              id="voice-picker"
              value={selectedVoice ?? ''}
              onChange={(e) => {
                session.setVoice(e.target.value);
                setSelectedVoice(e.target.value);
              }}
              className="min-h-11 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              data-testid="voice-picker"
            >
              {voices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {showCaptions && (
          <VoiceTranscript
            transcripts={transcripts}
            heading={L.captions}
            hideHeading
            testId="voice-realtime-captions"
            className="rounded-xl border border-border-light bg-surface-secondary p-3"
            listClassName="max-h-40"
          />
        )}

        <VoiceActionBar status={status} muted={muted} onToggleMute={session.toggleMuted}>
          <Button
            type="button"
            variant={captions ? 'default' : 'outline'}
            className="min-h-11"
            onClick={() => setCaptions(!captions)}
            aria-pressed={captions}
          >
            {L.captions}
          </Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
            {L.close}
          </Button>
        </VoiceActionBar>
      </div>
    </div>
  );
}

/** Read in the app's default store by the composer and the overlay itself. */
export function VoiceRealtimeToggle() {
  const [open, setOpen] = useAtom(voiceRealtimeOpenAtom);
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label={L.openMode}
      title={L.openMode}
      onClick={() => {
        // The AudioContexts must be born inside this gesture on mobile or
        // their output stays suspended; the session hook adopts them.
        primeAudio(CAPTURE_RATE, PLAYBACK_RATE);
        setOpen(true);
      }}
      className={cn(
        VOICE_CONTROL_BUTTON_CLASSES,
        open && 'border-accent-primary text-text-primary',
      )}
      data-testid="voice-mode-button"
    >
      <Mic className="size-4" aria-hidden="true" />
    </button>
  );
}

/** Mount target for the composer: renders the overlay only while open. */
export function VoiceRealtimeOverlay() {
  const [open, setOpen] = useAtom(voiceRealtimeOpenAtom);
  const close = useCallback(() => setOpen(false), [setOpen]);
  if (!open) {
    return null;
  }
  return (
    <Provider store={createStore()}>
      <SessionPanel onClose={close} />
    </Provider>
  );
}
