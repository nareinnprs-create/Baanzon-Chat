import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Shield } from 'lucide-react';
import { Button } from '@librechat/client';
import { Provider, createStore, useAtomValue, useAtom, useSetAtom } from 'jotai';
import type { VoiceToolCallStatus } from './types';
import {
  voiceCaptionsAtom,
  voiceErrorAtom,
  voiceErrorCodeAtom,
  voiceModeAtom,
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
import { VOICE_LABELS as L, formatVoiceDuration, formatVoiceLabel } from './labels';
import { announceDiyaOpen, setDiyaSessionActive } from './events';
import { VOICE_CONTROL_BUTTON_CLASSES } from './controlStyles';
import { isQuotaError, isVoiceActive } from './status';
import { inertBackground, trapTabKey } from './focus';
import { primeAudio } from '~/utils/voice/primeAudio';
import { useAuthToken } from '~/hooks/AuthContext';
import useWakeLock from '~/hooks/useWakeLock';
import { voiceFetch } from './authFetch';
import i18n from '~/locales/i18n';
import { cn } from '~/utils';

/**
 * Realtime voice overlay: the server cascade (streaming STT → LLM → streaming
 * TTS) behind one WebSocket. Kept as a direct-mount surface and shared visual
 * vocabulary; the composer/header/route entries now open the unified Diya
 * overlay. Voice ids stay generic — the server delivers the catalog and
 * consumes the chosen id without naming models.
 */

const HINTS = {
  idle: L.statusIdle,
  connecting: L.connectingHint,
  listening: L.listeningHint,
  thinking: L.statusThinking,
  speaking: L.speakingHint,
  muted: L.mutedHint,
  error: L.errorHint,
  offline: L.statusOffline,
  unsupported: L.statusUnsupported,
  interrupted: L.statusInterrupted,
} as const;

function remainingLabel(seconds: number): string {
  return formatVoiceLabel('remaining', { time: formatVoiceDuration(seconds) });
}

const untypedTranslate = i18n.t as unknown as (
  key: string,
  options?: Record<string, unknown>,
) => string;

function toolLabel(
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
): string {
  return untypedTranslate(key, { ...(values ?? {}), defaultValue: fallback });
}

const TOOL_STATUS_LABELS: Record<VoiceToolCallStatus, { key: string; fallback: string }> = {
  'pending-approval': {
    key: 'com_ui_voice_tool_status_pending_approval',
    fallback: 'Waiting for approval',
  },
  running: { key: 'com_ui_voice_tool_status_running', fallback: 'Running' },
  completed: { key: 'com_ui_voice_tool_status_completed', fallback: 'Done' },
  denied: { key: 'com_ui_voice_tool_status_denied', fallback: 'Denied' },
  error: { key: 'com_ui_voice_tool_status_error', fallback: 'Failed' },
  cancelled: { key: 'com_ui_voice_tool_status_cancelled', fallback: 'Cancelled' },
};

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
  const muted = useAtomValue(voiceMutedAtom);
  const mode = useAtomValue(voiceModeAtom);
  const error = useAtomValue(voiceErrorAtom);
  const errorCode = useAtomValue(voiceErrorCodeAtom);
  const transcripts = useAtomValue(voiceTranscriptsAtom);
  const voices = useAtomValue(voiceVoicesAtom);
  const remaining = useAtomValue(voiceRemainingSecondsAtom);
  const [captions, setCaptions] = useAtom(voiceCaptionsAtom);
  const [selectedVoice, setSelectedVoice] = useAtom(voiceSelectedVoiceAtom);
  const setRemaining = useSetAtom(voiceRemainingSecondsAtom);
  const token = useAuthToken();
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [remainingAt, setRemainingAt] = useState(() => Date.now());
  useWakeLock(isVoiceActive(status));

  useEffect(() => {
    setDiyaSessionActive(isVoiceActive(status));
    return () => setDiyaSessionActive(false);
  }, [status]);

  const showCaptions = captions && transcripts.length > 0;
  const displayedRemaining = Math.max(0, remaining - Math.floor((nowTick - remainingAt) / 1000));
  const remainingText = remainingLabel(displayedRemaining);
  const pendingApproval = session.pendingToolApproval;
  const toolCalls = session.toolCalls ?? [];

  // Server is the quota source: refresh from /api/voice/config while live.
  useEffect(() => {
    if (!isVoiceActive(status)) {
      return undefined;
    }
    setRemainingAt(Date.now());
    setNowTick(Date.now());
    let alive = true;
    const load = () => {
      void voiceFetch('/api/voice/config', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!alive || data == null) {
            return;
          }
          if (typeof data.remainingSeconds === 'number') {
            setRemaining(data.remainingSeconds);
            setRemainingAt(Date.now());
            setNowTick(Date.now());
          }
        })
        .catch(() => undefined);
    };
    const id = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    const poll = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(id);
      clearInterval(poll);
    };
  }, [status, token, setRemaining]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const restoreInert = inertBackground(dialogRef.current);
    return () => {
      restoreInert();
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
      const target = event.target as HTMLElement | null;
      const editable =
        target != null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON' ||
          target.isContentEditable);
      if (event.key === ' ' && !event.repeat && !editable && isVoiceActive(status)) {
        event.preventDefault();
        session.toggleMuted();
        return;
      }
      if ((event.key === 'p' || event.key === 'P') && !event.repeat && !editable) {
        session.setHolding?.(true);
      }
      trapTabKey(event, dialogRef.current);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'p' || event.key === 'P') {
        session.setHolding?.(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
    };
  }, [onClose, session, status]);

  const canRetry = status === 'error' || status === 'offline' || status === 'idle';
  const retryableCode =
    errorCode == null ||
    errorCode === 'rate' ||
    errorCode === 'timeout' ||
    errorCode === 'provider' ||
    errorCode === 'server';
  const onOrbToggle =
    status === 'error' || status === 'offline' || status === 'idle' ? onRetry : session.end;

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
            {status === 'connecting' && displayedRemaining === 0 ? '' : remainingText}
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
          <VoiceOrbStage status={status} onToggle={onOrbToggle} />
          {mode === 'hold-to-talk' ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              data-testid="voice-rt-ptt"
              aria-label={L.holdToTalk}
              onPointerDown={() => session.setHolding?.(true)}
              onPointerUp={() => session.setHolding?.(false)}
              onPointerLeave={() => session.setHolding?.(false)}
              onPointerCancel={() => session.setHolding?.(false)}
            >
              {L.holdToTalk}
            </Button>
          ) : null}
        </div>

        {pendingApproval != null ? (
          <section
            role="alertdialog"
            aria-labelledby="voice-tool-approval-title"
            data-testid="voice-tool-approval"
            className="flex flex-col gap-2 rounded-xl border-2 border-status-warning-border bg-status-warning-subtle p-3"
          >
            <h2 id="voice-tool-approval-title" className="text-sm font-semibold text-text-primary">
              {toolLabel('com_ui_voice_tool_approval_title', 'Approval needed')}
            </h2>
            <p className="text-sm text-text-primary">
              {toolLabel('com_ui_voice_tool_approval_prompt', '{{tool}} wants to run. {{reason}}', {
                tool: pendingApproval.toolName.replace(/_/g, ' '),
                reason: pendingApproval.approval.reason,
              })}
            </p>
            <p className="text-xs text-text-secondary">{pendingApproval.approval.category}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="min-h-11"
                onClick={() => session.confirmTool(pendingApproval.callId, true)}
              >
                {toolLabel('com_ui_voice_tool_approve', 'Approve')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => session.confirmTool(pendingApproval.callId, false)}
              >
                {toolLabel('com_ui_voice_tool_reject', 'Reject')}
              </Button>
            </div>
          </section>
        ) : null}

        {toolCalls.length > 0 ? (
          <ul
            aria-live="polite"
            data-testid="voice-tool-status"
            className="flex flex-col gap-1 rounded-xl border border-border-light bg-surface-secondary p-3 text-xs text-text-secondary"
          >
            {toolCalls.slice(-4).map((call) => {
              const status = TOOL_STATUS_LABELS[call.status];
              return (
                <li key={call.callId} className="flex items-center justify-between gap-2">
                  <span>{call.toolName.replace(/_/g, ' ')}</span>
                  <span>{toolLabel(status.key, status.fallback)}</span>
                </li>
              );
            })}
          </ul>
        ) : null}

        {error != null ? (
          <VoiceErrorAlert
            error={error}
            testId="voice-realtime-error"
            onRetry={canRetry && retryableCode && !isQuotaError(error) ? onRetry : undefined}
          />
        ) : null}

        <p
          className="flex items-center gap-1 text-xs text-text-secondary"
          data-testid="voice-privacy"
        >
          <Shield className="size-3 shrink-0" aria-hidden="true" />
          <span>{L.privacyNote}</span>
        </p>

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
        announceDiyaOpen();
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
  return createPortal(
    <Provider store={createStore()}>
      <SessionPanel onClose={close} />
    </Provider>,
    document.body,
  );
}
