import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CircleSlash2, Waves, X } from 'lucide-react';
import { Button, EmptyState, TooltipAnchor } from '@librechat/client';
import type {
  VoiceHistoryTurn,
  VoiceOptions,
  VoiceStatus,
  VoiceTranscriptRole,
  VoiceTurnAttachment,
} from './types';
import {
  VoiceActionBar,
  VoiceErrorAlert,
  VoiceOrbStage,
  VoiceStatusPill,
  VoiceTranscript,
} from './VoiceVisuals';
import { VOICE_LANGUAGES, readVoiceLanguage, writeVoiceLanguage } from './languages';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { VOICE_LABELS as L, formatVoiceLabel } from './labels';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import LiveVisualControls from './live/LiveVisualControls';
import { useAuthToken } from '~/hooks/AuthContext';
import useLiveVisual from './live/useLiveVisual';
import useDiyaVoice from '~/hooks/useDiyaVoice';
import { requestVisualTurn } from './live/api';
import { isVoiceActive } from './status';
import { voiceFetch } from './authFetch';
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

/**
 * The Diya Orb session panel: status, orb, transcript, mute, barge-in and end
 * session, across explicit error and unsupported states. It owns the session
 * through {@link useDiyaVoice} and renders one branch per lifecycle status.
 * The default `turn` posts to the backend turn endpoint with the session's
 * Bearer token; the model identity stays on the server.
 */
export default function VoicePanel({
  turn,
  vad,
  tickMs,
  autoStart,
  onTranscript,
  title,
  className,
  variant = 'page',
  onClose,
}: VoicePanelProps) {
  const token = useAuthToken();
  const languageSelectId = useId();
  const [language, setLanguage] = useState(readVoiceLanguage);
  /** Minutes left today, so the orb's limit is visible before it is hit. */
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const live = useLiveVisual();

  const defaultTurn = useCallback(
    (
      text: string,
      history: VoiceHistoryTurn[],
      signal: AbortSignal,
      languageHint?: string,
      attachment?: VoiceTurnAttachment,
    ) =>
      attachment != null && attachment.frames.length > 0
        ? requestVisualTurn(
            text,
            history,
            signal,
            token ?? undefined,
            languageHint,
            attachment.frames,
          )
        : requestDiyaTurn(text, history, signal, token ?? undefined, languageHint),
    [token],
  );

  const voice = useDiyaVoice({
    turn: turn ?? defaultTurn,
    language,
    vad,
    tickMs,
    autoStart,
    onTranscript,
    token,
    captureTurnAttachment: live.getAttachment,
  });

  const { status } = voice;
  // Refresh the remaining-minutes line whenever a session settles (mount, end
  // of call, error) so it reflects the minutes the call just spent.
  const settled = status === 'idle' || status === 'error';
  useEffect(() => {
    if (!settled) {
      return;
    }
    let live = true;
    void voiceFetch('/api/voice/config', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (live && typeof data?.remainingSeconds === 'number') {
          setRemainingSeconds(data.remainingSeconds);
        }
      })
      .catch(() => {
        /* the limit line is informational; a failed read hides it */
      });
    return () => {
      live = false;
    };
  }, [token, settled]);

  const active = isVoiceActive(status);
  const wasActiveRef = useRef(active);
  const stopLiveVisual = live.stopAll;
  useEffect(() => {
    if (wasActiveRef.current && !active) {
      stopLiveVisual();
    }
    wasActiveRef.current = active;
  }, [active, stopLiveVisual]);
  const overlay = variant === 'overlay';
  const heading = title ?? L.title;
  const remainingLabel =
    remainingSeconds != null
      ? formatVoiceLabel('remaining', {
          time: `${Math.max(0, Math.ceil(remainingSeconds / 60))}m`,
        })
      : null;

  useEffect(() => {
    if (!overlay || !onClose) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [overlay, onClose]);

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
    </div>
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

  if (!overlay) {
    return (
      <WorkspaceShell
        title={heading}
        description={L.description}
        icon={<Waves className="size-5" aria-hidden="true" />}
        actions={<OpenSidebar testId="voice-open-sidebar-button" className="md:hidden" />}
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
                  <VoiceStatusPill
                    status={status}
                    hint={statusAnnouncement(status, voice.bargeIn)}
                  />
                  <VoiceOrbStage
                    status={status}
                    micLevel={voice.micLevel}
                    onToggle={voice.toggle}
                  />
                  {remainingLabel != null ? (
                    <p className="text-xs text-text-secondary" data-testid="voice-remaining">
                      {remainingLabel}
                    </p>
                  ) : null}
                  {voice.bargeIn ? (
                    <p role="status" className="text-xs font-medium text-text-primary">
                      {L.bargeInActive}
                    </p>
                  ) : null}
                  {voice.error != null ? (
                    <VoiceErrorAlert
                      error={voice.error}
                      testId="voice-error"
                      onRetry={!active ? () => void voice.start() : undefined}
                      className="w-full max-w-lg"
                    />
                  ) : null}
                  {languageSelect}
                  <LiveVisualControls live={live} className="w-full" />
                  <VoiceActionBar
                    status={status}
                    muted={voice.muted}
                    onToggleMute={() => voice.setMuted(!voice.muted)}
                    onInterrupt={voice.interrupt}
                  />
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
                        <span className="font-medium">{`${ROLE_LABELS[line.role]}: ${line.text}`}</span>
                      </li>
                    ))}
                </ul>
              )}
            </section>
            <section className="rounded-2xl border border-border-light bg-surface-primary-alt p-4">
              <h2 className="text-sm font-semibold text-text-primary">{L.helpTitle}</h2>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-sm text-text-secondary">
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
      <header className="flex shrink-0 items-center justify-between gap-2">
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
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto py-4">
            <VoiceStatusPill status={status} hint={statusAnnouncement(status, voice.bargeIn)} />
            <VoiceOrbStage status={status} micLevel={voice.micLevel} onToggle={voice.toggle} />
            {voice.bargeIn ? (
              <p role="status" className="text-xs font-medium text-text-primary">
                {L.bargeInActive}
              </p>
            ) : null}
            {voice.error != null ? (
              <VoiceErrorAlert
                error={voice.error}
                testId="voice-error"
                onRetry={!active ? () => void voice.start() : undefined}
                className="w-full max-w-md"
              />
            ) : null}
            {languageSelect}
          </div>
          <div className="flex shrink-0 flex-col gap-3">
            <VoiceTranscript
              transcripts={voice.transcripts}
              heading={L.transcriptHeading}
              hideHeading
              className="max-h-40 overflow-hidden rounded-xl border border-border-light bg-surface-secondary-alt p-3"
              listClassName="max-h-28"
            />
            <LiveVisualControls live={live} className="w-full" />
            <VoiceActionBar
              status={status}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted(!voice.muted)}
              onInterrupt={voice.interrupt}
            />
          </div>
        </>
      )}
    </section>
  );
}
