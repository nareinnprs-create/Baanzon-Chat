import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { useSetAtom } from 'jotai';
import { Constants } from 'librechat-data-provider';
import { CircleSlash2, Mic, Shield, Waves, X } from 'lucide-react';
import { Button, EmptyState, TooltipAnchor } from '@librechat/client';
import type { Agents } from 'librechat-data-provider';
import type {
  VoiceHistoryTurn,
  VoiceOptions,
  VoiceStatus,
  VoiceTranscriptRole,
  VoiceTurnAttachment,
} from './types';
import type { VoiceSessionSummary } from '~/hooks/Chat/diyaChatBridge';
import type { AudioInputDevice } from '~/utils/voice/devices';
import type { LiveVisualSource } from './live/types';
import {
  VoiceActionBar,
  VoiceErrorAlert,
  VoiceOrbStage,
  VoiceStatusPill,
  VoiceTranscript,
} from './VoiceVisuals';
import { VOICE_LANGUAGES, readVoiceLanguage, writeVoiceLanguage } from './languages';
import { VOICE_LABELS as L, formatVoiceDuration, formatVoiceLabel } from './labels';
import { listAudioInputs, onAudioDeviceChange } from '~/utils/voice/devices';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import LiveVisualControls from './live/LiveVisualControls';
import { requestVisualTurnDetailed } from './live/api';
import { ChatContext } from '~/Providers/ChatContext';
import { useAuthToken } from '~/hooks/AuthContext';
import useLiveVisual from './live/useLiveVisual';
import useDiyaVoice from '~/hooks/useDiyaVoice';
import useWakeLock from '~/hooks/useWakeLock';
import { isVoiceActive } from './status';
import { voiceFetch } from './authFetch';
import { voiceErrorAtom } from './atoms';
import { requestDiyaTurn } from './api';
import { cn } from '~/utils';

export interface VoicePanelProps extends VoiceOptions {
  title?: string;
  className?: string;
  /** `'page'` (default) is the documented route workspace; `'overlay'` is the
   *  ChatGPT-style full-screen voice mode: compact header, centered orb and a
   *  transcript pinned above the controls. */
  variant?: 'page' | 'overlay';
  /** Renders the close control (overlay mode) and is called by it. */
  onClose?: () => void;
  /** Optional turn-timeout override (ms); defaults to DIYA_TURN_TIMEOUT_MS (180s). */
  turnTimeoutMs?: number;
}

const ROLE_LABELS: Record<VoiceTranscriptRole, string> = {
  user: L.speakerYou,
  assistant: L.speakerAssistant,
};

function statusAnnouncement(status: VoiceStatus, bargeIn: boolean): string {
  if (bargeIn) {
    return L.announceBargeIn;
  }
  if (status === 'listening') {
    return L.announceListening;
  }
  if (status === 'speaking') {
    return L.announceSpeaking;
  }
  if (status === 'muted') {
    return L.announceMuted;
  }
  if (status === 'idle') {
    return L.announceIdle;
  }
  return '';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A' ||
    target.isContentEditable
  );
}

/**
 * The Diya Orb session panel: status, orb, transcript, mute, barge-in and end
 * session, across explicit error and unsupported states. It owns the session
 * through {@link useDiyaVoice} and renders one branch per lifecycle status.
 * The default `turn` posts to the backend turn endpoint with the session's
 * Bearer token; the model identity stays on the server.
 */
export default function VoicePanel({
  turn,
  stream,
  vad,
  tickMs,
  autoStart,
  onTranscript,
  title,
  className,
  variant = 'page',
  onClose,
  turnTimeoutMs,
}: VoicePanelProps) {
  const token = useAuthToken();
  const languageSelectId = useId();
  const deviceSelectId = useId();
  const [language, setLanguage] = useState(readVoiceLanguage);
  /** Seconds left today from the server, so the orb's limit is visible before it is hit. */
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [remainingAt, setRemainingAt] = useState(() => Date.now());
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [visualEnabled, setVisualEnabled] = useState(true);
  const [sessionSummary, setSessionSummary] = useState<VoiceSessionSummary | null>(null);
  const [pendingActionLabel, setPendingActionLabel] = useState<string | null>(null);
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [consentSource, setConsentSource] = useState<LiveVisualSource | null>(null);
  const setVoiceError = useSetAtom(voiceErrorAtom);
  const chat = useContext(ChatContext);
  const conversationId = chat?.conversation?.conversationId;
  const visualConversationId =
    conversationId && conversationId !== Constants.NEW_CONVO ? conversationId : undefined;
  const chatHref = conversationId ? `/c/${conversationId}` : '/c/new';

  const live = useLiveVisual();

  const defaultTurn = useCallback(
    async (
      text: string,
      history: VoiceHistoryTurn[],
      signal: AbortSignal,
      languageHint?: string,
      attachment?: VoiceTurnAttachment,
    ) => {
      if (visualEnabled && attachment != null && attachment.frames.length > 0) {
        const result = await requestVisualTurnDetailed(
          text,
          history,
          signal,
          token ?? undefined,
          languageHint,
          attachment.frames,
          visualConversationId,
        );
        return result.reply;
      }
      return requestDiyaTurn(text, history, signal, token ?? undefined, languageHint);
    },
    [token, visualConversationId, visualEnabled],
  );

  const voice = useDiyaVoice({
    turn: turn ?? defaultTurn,
    stream,
    language,
    vad,
    tickMs,
    autoStart,
    onTranscript,
    token,
    captureTurnAttachment: () => (visualEnabled ? live.getAttachment() : null),
    audioDeviceId: selectedDevice || undefined,
    turnTimeoutMs,
  });

  const { status } = voice;
  const active = isVoiceActive(status);
  useWakeLock(active);

  // Server is the quota source: poll /api/voice/config while live and on
  // settle; local ticks only interpolate the displayed countdown.
  const settled = status === 'idle' || status === 'error' || status === 'offline';
  useEffect(() => {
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
            setRemainingSeconds(data.remainingSeconds);
            setRemainingAt(Date.now());
            setNowTick(Date.now());
          }
          if (typeof data.features?.visual === 'boolean') {
            setVisualEnabled(data.features.visual);
          }
        })
        .catch(() => {
          /* the limit line is informational; a failed read hides it */
        });
    };
    load();
    const id = active ? setInterval(load, 15_000) : undefined;
    return () => {
      alive = false;
      if (id != null) {
        clearInterval(id);
      }
    };
  }, [token, active, settled]);

  useEffect(() => {
    if (!active || remainingSeconds == null) {
      return undefined;
    }
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active, remainingSeconds]);

  useEffect(() => {
    if (active && remainingSeconds === 0) {
      voice.stop();
      setVoiceError(L.quotaReached);
    }
  }, [active, remainingSeconds, setVoiceError, voice]);

  // Microphone picker: list inputs and react to devicechange (hot-plug).
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void listAudioInputs().then((list) => {
        if (!alive) {
          return;
        }
        setDevices(list);
        setSelectedDevice((current) => {
          if (current && !list.some((device) => device.deviceId === current)) {
            return '';
          }
          return current;
        });
      });
    };
    refresh();
    const off = onAudioDeviceChange(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const stopLiveVisual = live.stopAll;
  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (wasActiveRef.current && !active) {
      stopLiveVisual();
      setConsentSource(null);
      const turnBridge = turn as
        | {
            getSessionSummary?: (
              turns: Array<{ role: 'user' | 'assistant'; text: string }>,
              lang?: string,
            ) => VoiceSessionSummary;
            getPendingAction?: () => Agents.PendingAction | null;
          }
        | undefined;
      if (typeof turnBridge?.getSessionSummary === 'function') {
        const turns = voice.transcripts
          .filter((line) => line.final && !line.hitlPrompt && !line.id.startsWith('chat-tool-'))
          .map((line) => ({ role: line.role, text: line.text }));
        setSessionSummary(turnBridge.getSessionSummary(turns, language));
      }
      if (typeof turnBridge?.getPendingAction === 'function') {
        const action = turnBridge.getPendingAction();
        if (action == null) {
          setPendingActionLabel(null);
        } else if (action.payload.type === 'tool_approval') {
          const names = action.payload.action_requests
            .map((request) => request.name)
            .filter(Boolean)
            .slice(0, 3)
            .join(', ');
          setPendingActionLabel((names || 'tool').replace(/_/g, ' '));
        } else {
          setPendingActionLabel(action.payload.question?.question ?? '');
        }
      }
    }
    if (active) {
      setSessionSummary(null);
      setPendingActionLabel(null);
    }
    wasActiveRef.current = active;
  }, [active, language, stopLiveVisual, turn, voice.transcripts]);

  const overlay = variant === 'overlay';
  const heading = title ?? L.title;
  const displayedRemaining =
    remainingSeconds == null
      ? null
      : Math.max(0, remainingSeconds - Math.floor((nowTick - remainingAt) / 1000));
  const remainingLabel =
    displayedRemaining != null
      ? formatVoiceLabel('remaining', { time: formatVoiceDuration(displayedRemaining) })
      : null;

  const pttHeldRef = useRef(false);

  // Keyboard: Space toggles mute, Esc ends the session (and closes overlay),
  // hold P for push-to-talk.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isVoiceActive(voice.status)) {
          voice.stop();
        }
        if (overlay && onClose) {
          onClose();
        }
        return;
      }
      if (event.key === ' ' && !event.repeat && !isEditableTarget(event.target)) {
        if (isVoiceActive(voice.status)) {
          event.preventDefault();
          voice.setMuted(!voice.muted);
        }
        return;
      }
      if ((event.key === 'p' || event.key === 'P') && !event.repeat) {
        if (isEditableTarget(event.target)) {
          return;
        }
        pttHeldRef.current = true;
        if (!isVoiceActive(voice.status)) {
          void voice.start();
        }
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'p' || event.key === 'P') {
        if (pttHeldRef.current) {
          pttHeldRef.current = false;
          if (isVoiceActive(voice.status)) {
            voice.endUtterance();
          }
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
    };
  }, [overlay, onClose, voice]);

  const requestVisual = useCallback(
    (source: LiveVisualSource) => {
      const current = source === 'camera' ? live.camera.status : live.screen.status;
      if (current === 'live' || current === 'requesting') {
        if (source === 'camera') {
          live.stopCamera();
        } else {
          live.stopScreen();
        }
        return;
      }
      setConsentSource(source);
    },
    [live],
  );

  const consentLive = {
    ...live,
    startCamera: () => {
      setConsentSource('camera');
      return Promise.resolve();
    },
    startScreen: () => {
      setConsentSource('screen');
      return Promise.resolve();
    },
    toggleCamera: () => requestVisual('camera'),
    toggleScreen: () => requestVisual('screen'),
  };

  const confirmConsent = () => {
    const source = consentSource;
    setConsentSource(null);
    if (source === 'camera') {
      void live.startCamera();
    } else if (source === 'screen') {
      void live.startScreen();
    }
  };

  const pttButton = (
    <Button
      type="button"
      variant="outline"
      size="default"
      className="min-h-11 gap-2"
      data-testid="voice-ptt-button"
      aria-label={active ? L.releaseToStop : L.pressToTalk}
      onPointerDown={(event) => {
        event.preventDefault();
        pttHeldRef.current = true;
        if (!isVoiceActive(voice.status)) {
          void voice.start();
        }
      }}
      onPointerUp={() => {
        pttHeldRef.current = false;
        if (isVoiceActive(voice.status)) {
          voice.endUtterance();
        }
      }}
      onPointerLeave={() => {
        if (pttHeldRef.current && isVoiceActive(voice.status)) {
          pttHeldRef.current = false;
          voice.endUtterance();
        }
      }}
      onPointerCancel={() => {
        pttHeldRef.current = false;
        if (isVoiceActive(voice.status)) {
          voice.endUtterance();
        }
      }}
    >
      <Mic className="size-4" aria-hidden="true" />
      <span>{active ? L.releaseToStop : L.pressToTalk}</span>
    </Button>
  );

  const languageSelect = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <label htmlFor={languageSelectId} className="text-sm text-text-secondary">
        {L.language}
      </label>
      <select
        id={languageSelectId}
        data-testid="voice-language"
        value={language}
        disabled={status === 'connecting'}
        onChange={(event) => {
          setLanguage(event.target.value);
          writeVoiceLanguage(event.target.value);
        }}
        className="min-h-11 max-w-[11rem] rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      >
        <option value="">{L.languageAuto}</option>
        {VOICE_LANGUAGES.map((entry) => (
          <option key={entry.code} value={entry.code}>
            {entry.label}
          </option>
        ))}
      </select>
      {devices.length > 0 ? (
        <>
          <label htmlFor={deviceSelectId} className="text-sm text-text-secondary">
            {L.devicePicker}
          </label>
          <select
            id={deviceSelectId}
            data-testid="voice-device"
            value={selectedDevice}
            disabled={status === 'connecting'}
            onChange={(event) => setSelectedDevice(event.target.value)}
            className="min-h-11 max-w-[12rem] rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <option value="">{L.deviceDefault}</option>
            {devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label}
              </option>
            ))}
          </select>
        </>
      ) : null}
    </div>
  );

  const consentSheet =
    consentSource != null ? (
      <section
        role="dialog"
        aria-label={L.consentTitle}
        aria-modal="false"
        data-testid="voice-visual-consent"
        className="w-full max-w-md rounded-xl border border-border-light bg-surface-secondary p-3 text-sm"
      >
        <h3 className="font-semibold text-text-primary">{L.consentTitle}</h3>
        <p className="mt-1 text-xs text-text-secondary">{L.consentPrivacy}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="default"
            size="sm"
            className="min-h-11"
            onClick={confirmConsent}
          >
            {consentSource === 'screen' ? L.consentScreen : L.consentCamera}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={() => setConsentSource(null)}
          >
            {L.consentCancel}
          </Button>
        </div>
      </section>
    ) : null;

  const privacyIndicator = (
    <span
      data-testid="voice-privacy"
      className="inline-flex items-center gap-1 text-xs text-text-secondary"
    >
      <Shield className="size-3 shrink-0" aria-hidden="true" />
      <span>{L.privacyNote}</span>
    </span>
  );

  let retryHandler: (() => void) | undefined;
  if (active) {
    retryHandler = voice.canRetryTurn ? voice.retryTurn : undefined;
  } else {
    retryHandler = () => void voice.start();
  }

  const newSessionButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="min-h-11"
      data-testid="voice-new-session"
      onClick={() => voice.newSession?.()}
    >
      {L.newSession}
    </Button>
  );

  const unsupportedBody = (
    <div data-testid="voice-unsupported" className="mx-auto w-full max-w-md">
      <EmptyState
        icon={CircleSlash2}
        title={L.unsupportedTitle}
        description={L.unsupportedDescription}
      />
    </div>
  );

  const sessionEndPanel =
    !active && (sessionSummary != null || pendingActionLabel != null) ? (
      <section
        data-testid="voice-session-summary"
        className="w-full max-w-md rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-primary"
      >
        {sessionSummary != null ? (
          <>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {L.sessionSummary}
            </h3>
            <p className="mt-1">{sessionSummary.summary}</p>
            {sessionSummary.actionItems.length > 0 ? (
              <>
                <h4 className="mt-2 text-xs font-semibold text-text-secondary">{L.actionItems}</h4>
                <ul className="mt-1 list-disc space-y-0.5 ps-4 text-xs">
                  {sessionSummary.actionItems.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
        {pendingActionLabel != null ? (
          <div className="mt-2 rounded-lg border border-status-warning-border bg-status-warning-subtle p-2 text-xs">
            <p className="font-medium">
              {L.pendingAction}: {pendingActionLabel}
            </p>
            <a
              href={chatHref}
              data-testid="voice-pending-action-link"
              className="mt-1 inline-flex min-h-11 items-center font-medium text-text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              {L.pendingActionCta}
            </a>
          </div>
        ) : null}
      </section>
    ) : null;

  const statusBar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <VoiceStatusPill status={status} hint={statusAnnouncement(status, voice.bargeIn)} />
      <div className="flex flex-wrap items-center gap-2">
        {remainingLabel != null ? (
          <span className="text-xs text-text-secondary" data-testid="voice-remaining">
            {remainingLabel}
          </span>
        ) : null}
        {privacyIndicator}
      </div>
    </div>
  );

  if (!overlay) {
    return (
      <WorkspaceShell
        title={heading}
        description={L.description}
        icon={<Waves className="size-5" aria-hidden="true" />}
        actions={
          <>
            {newSessionButton}
            <OpenSidebar testId="voice-open-sidebar-button" className="md:hidden" />
          </>
        }
        className={cn('pt-[env(safe-area-inset-top)]', className)}
        contentClassName="bg-surface-primary"
      >
        <div className="mx-auto grid min-h-full w-full max-w-5xl gap-4 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col gap-4">
            {status === 'unsupported' ? (
              <div className="rounded-2xl border border-border-light bg-surface-primary-alt p-6">
                {unsupportedBody}
              </div>
            ) : (
              <>
                <div className="flex flex-col items-center gap-4 rounded-2xl border border-border-light bg-surface-secondary-alt p-4 sm:p-6">
                  {statusBar}
                  <VoiceOrbStage
                    status={status}
                    interrupted={voice.bargeIn}
                    onToggle={voice.toggle}
                  />
                  {voice.bargeIn ? (
                    <p role="status" className="text-xs font-medium text-text-primary">
                      {L.bargeInActive}
                    </p>
                  ) : null}
                  {voice.error != null ? (
                    <VoiceErrorAlert
                      error={voice.error}
                      testId="voice-error"
                      onRetry={retryHandler}
                      className="w-full max-w-lg"
                    />
                  ) : null}
                  {languageSelect}
                  {visualEnabled ? consentSheet : null}
                  {visualEnabled ? (
                    <LiveVisualControls live={consentLive} className="w-full" />
                  ) : null}
                  {sessionEndPanel}
                  <VoiceActionBar
                    status={status}
                    muted={voice.muted}
                    onToggleMute={() => voice.setMuted(!voice.muted)}
                    onInterrupt={voice.interrupt}
                    onEnd={active ? voice.stop : undefined}
                  >
                    {pttButton}
                  </VoiceActionBar>
                </div>
                <VoiceTranscript
                  transcripts={voice.transcripts}
                  heading={L.transcriptHeading}
                  className="rounded-2xl border border-border-light bg-surface-primary-alt p-4"
                  listClassName="max-h-80"
                />
              </>
            )}
          </div>
          <aside className="flex min-w-0 flex-col gap-4" aria-label={L.helpTitle}>
            <section className="rounded-2xl border border-border-light bg-surface-primary-alt p-4">
              <h2 className="text-sm font-semibold text-text-primary">{L.recentHeading}</h2>
              {voice.transcripts.length === 0 ? (
                <p className="mt-2 text-sm text-text-secondary">{L.recentEmpty}</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {voice.transcripts
                    .slice(-4)
                    .reverse()
                    .map((line) => (
                      <li key={line.id} className="truncate text-sm text-text-secondary">
                        <span
                          dir="auto"
                          className="font-medium"
                        >{`${ROLE_LABELS[line.role]}: ${line.text}`}</span>
                      </li>
                    ))}
                </ul>
              )}
              <a
                href={chatHref}
                data-testid="voice-continue-chat"
                className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                {L.continueInChat}
              </a>
            </section>
            <section className="rounded-2xl border border-border-light bg-surface-primary-alt p-4">
              <h2 className="text-sm font-semibold text-text-primary">{L.helpTitle}</h2>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-4 text-sm text-text-secondary">
                <li>{L.tipSpeak}</li>
                <li>{L.tipInterrupt}</li>
                <li>{L.tipLanguage}</li>
              </ul>
            </section>
          </aside>
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <section
      aria-label={heading}
      className={cn(
        'relative flex h-full min-h-0 flex-col overflow-hidden bg-gradient-to-b from-surface-primary to-surface-secondary text-text-primary',
        'px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6',
        className,
      )}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Waves className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-text-primary">{heading}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {remainingLabel != null ? (
            <span className="text-xs text-text-secondary" data-testid="voice-remaining">
              {remainingLabel}
            </span>
          ) : null}
          {newSessionButton}
          {onClose ? (
            <TooltipAnchor
              description={L.close}
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={L.close}
                  data-testid="voice-close-button"
                  onClick={onClose}
                  className="min-h-11 min-w-11 rounded-full"
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          ) : null}
        </div>
      </header>

      {status === 'unsupported' ? (
        <div className="flex min-h-0 flex-1 items-center justify-center py-6">
          {unsupportedBody}
        </div>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <VoiceStatusPill status={status} hint={statusAnnouncement(status, voice.bargeIn)} />
            {privacyIndicator}
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto py-4">
            <VoiceOrbStage status={status} interrupted={voice.bargeIn} onToggle={voice.toggle} />
            {voice.bargeIn ? (
              <p role="status" className="text-xs font-medium text-text-primary">
                {L.bargeInActive}
              </p>
            ) : null}
            {voice.error != null ? (
              <VoiceErrorAlert
                error={voice.error}
                testId="voice-error"
                onRetry={retryHandler}
                className="w-full max-w-md"
              />
            ) : null}
            {languageSelect}
            {visualEnabled ? consentSheet : null}
          </div>
          <div className="flex shrink-0 flex-col gap-3">
            <VoiceTranscript
              transcripts={voice.transcripts}
              heading={L.transcriptHeading}
              hideHeading
              className="max-h-40 overflow-hidden rounded-xl border border-border-light bg-surface-secondary-alt p-3"
              listClassName="max-h-28"
            />
            {sessionEndPanel}
            {visualEnabled ? <LiveVisualControls live={consentLive} className="w-full" /> : null}
            <VoiceActionBar
              status={status}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted(!voice.muted)}
              onInterrupt={voice.interrupt}
              onEnd={active ? voice.stop : undefined}
            >
              {pttButton}
              {onClose ? (
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  className="min-h-11"
                  data-testid="voice-continue-chat-button"
                  onClick={onClose}
                >
                  {L.continueInChat}
                </Button>
              ) : null}
            </VoiceActionBar>
          </div>
        </>
      )}
    </section>
  );
}
