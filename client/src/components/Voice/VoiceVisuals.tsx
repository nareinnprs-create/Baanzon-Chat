import { useEffect, useRef } from 'react';
import { useAtomValue } from 'jotai';
import { Camera, Monitor } from 'lucide-react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { ReactNode } from 'react';
import type { VoiceStatus, VoiceTranscript as VoiceTranscriptLine } from './types';
import { isQuotaError, isVoiceActive, VOICE_STATUS_LABELS, voiceStatusTone } from './status';
import { voiceMicLevelAtom, voiceOutputLevelAtom } from './atoms';
import { LIVE_LABELS, formatLiveLabel } from './live/labels';
import { VOICE_LABELS as L } from './labels';
import { cn } from '~/utils';
import Orb from './Orb';

const ROLE_LABELS = {
  user: L.speakerYou,
  assistant: L.speakerAssistant,
} as const;

function visualBadgeLabel(visual: NonNullable<VoiceTranscriptLine['visual']>): string {
  const hasCamera = visual.sources.includes('camera');
  const hasScreen = visual.sources.includes('screen');
  if (hasCamera && hasScreen) {
    return LIVE_LABELS.badgeBoth;
  }
  if (hasScreen) {
    return LIVE_LABELS.badgeScreen;
  }
  if (hasCamera) {
    return LIVE_LABELS.badgeCamera;
  }
  return formatLiveLabel('badgeVisual', { count: visual.frames });
}

export interface VoiceStatusPillProps {
  status: VoiceStatus;
  /** Defaults to the shared status label; the realtime surface passes its hint. */
  label?: string;
  /** Extra screen-reader announcement rendered after the visible label. */
  hint?: string;
  testId?: string;
  className?: string;
}

/** One live status pill shared by the panel, overlay and workspace. */
export function VoiceStatusPill({
  status,
  label,
  hint,
  testId = 'voice-status',
  className,
}: VoiceStatusPillProps) {
  const busy = status === 'connecting' || status === 'thinking';
  const live = isVoiceActive(status);
  return (
    <p
      role="status"
      aria-live="polite"
      data-testid={testId}
      className={cn(
        'inline-flex min-h-8 items-center gap-2 rounded-full border border-border-light bg-surface-secondary px-3 py-1.5 text-sm font-medium text-text-primary',
        className,
      )}
    >
      {busy ? (
        <Spinner className={cn('size-4 shrink-0', voiceStatusTone(status))} aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full bg-current',
            voiceStatusTone(status),
            live && 'motion-safe:animate-pulse',
          )}
        />
      )}
      <span>{label ?? VOICE_STATUS_LABELS[status]}</span>
      {hint ? <span className="sr-only">{hint}</span> : null}
    </p>
  );
}

const BAR_PATTERN = [0.35, 0.7, 0.5, 0.9, 0.45, 0.8, 0.6, 0.3];

function waveformBarHeight(status: VoiceStatus, base: number, level: number): number {
  if (status === 'listening') {
    return 12 + Math.round(base * level * 88);
  }
  if (status === 'speaking') {
    // Output-reactive when an analyser level is present, gently pulsing otherwise.
    return level > 0.01 ? 12 + Math.round(base * level * 88) : 20 + Math.round(base * 50);
  }
  if (status === 'thinking') {
    return 20 + Math.round(base * 70);
  }
  if (status === 'muted') {
    return 8;
  }
  return 10;
}

export interface VoiceWaveformProps {
  status: VoiceStatus;
  /** Latest microphone amplitude in 0..1. */
  micLevel?: number;
  bars?: number;
  className?: string;
}

/**
 * Decorative level bars. Heights follow the mic while listening and pulse
 * while thinking/speaking; colour and motion come from semantic tokens and
 * `motion-safe` variants so reduced-motion users get a still meter.
 */
export function VoiceWaveform({ status, micLevel = 0, bars = 16, className }: VoiceWaveformProps) {
  const level = Math.min(Math.max(micLevel, 0), 1);
  const speaking = status === 'speaking' || status === 'thinking';
  return (
    <div
      aria-hidden="true"
      data-testid="voice-waveform"
      className={cn(
        'flex h-10 items-center justify-center gap-1',
        voiceStatusTone(status),
        className,
      )}
    >
      {Array.from({ length: bars }, (_, index) => {
        const base = BAR_PATTERN[index % BAR_PATTERN.length];
        const height = waveformBarHeight(status, base, level);
        return (
          <span
            key={index}
            className={cn(
              'w-1 rounded-full bg-current transition-[height] duration-150 ease-out motion-reduce:transition-none',
              speaking && 'motion-safe:animate-pulse',
            )}
            style={{
              height: `${height}%`,
              animationDelay: speaking ? `${(index % 5) * 90}ms` : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

export interface VoiceOrbStageProps {
  status: VoiceStatus;
  /** Explicit level override; when omitted the stage subscribes to the atoms. */
  micLevel?: number;
  interrupted?: boolean;
  onToggle?: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * The orb and its level meter as one centered stage. It alone subscribes to
 * the 10Hz mic/output level atoms so the rest of the panel does not re-render.
 */
export function VoiceOrbStage({
  status,
  micLevel,
  interrupted,
  onToggle,
  disabled,
  className,
}: VoiceOrbStageProps) {
  const micAtom = useAtomValue(voiceMicLevelAtom);
  const outputAtom = useAtomValue(voiceOutputLevelAtom);
  let level = 0;
  if (micLevel != null) {
    level = micLevel;
  } else if (status === 'speaking' || status === 'thinking') {
    level = outputAtom;
  } else if (status === 'listening') {
    level = micAtom;
  }
  return (
    <div
      data-testid="voice-orb-stage"
      className={cn('flex flex-col items-center justify-center gap-2', className)}
    >
      <Orb
        status={status}
        micLevel={level}
        interrupted={interrupted}
        onToggle={onToggle}
        disabled={disabled}
      />
      <VoiceWaveform status={status} micLevel={level} className="w-36" />
    </div>
  );
}

export interface VoiceTranscriptProps {
  transcripts: VoiceTranscriptLine[];
  heading?: string;
  hideHeading?: boolean;
  emptyText?: string;
  className?: string;
  listClassName?: string;
  testId?: string;
  emptyTestId?: string;
}

/** Shared running transcript: role label, final/interim text and empty hint. */
export function VoiceTranscript({
  transcripts,
  heading = L.transcriptHeading,
  hideHeading = false,
  emptyText = L.transcriptEmpty,
  className,
  listClassName,
  testId,
  emptyTestId = 'voice-transcript-empty',
}: VoiceTranscriptProps) {
  const endRef = useRef<HTMLLIElement>(null);
  const last = transcripts[transcripts.length - 1];

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [transcripts.length, last?.text]);

  return (
    <section
      aria-label={heading}
      className={cn('flex flex-col gap-2', className)}
      data-testid={testId}
    >
      <h3 className={cn('text-sm font-semibold text-text-primary', hideHeading && 'sr-only')}>
        {heading}
      </h3>
      {transcripts.length === 0 ? (
        <p className="text-sm text-text-secondary" data-testid={emptyTestId}>
          {emptyText}
        </p>
      ) : (
        <ul className={cn('flex flex-col gap-2 overflow-y-auto', listClassName)}>
          {transcripts.map((line, index) => (
            <li
              key={line.id}
              ref={index === transcripts.length - 1 ? endRef : undefined}
              data-testid="voice-transcript-line"
              className="flex flex-col gap-0.5 rounded-xl border border-border-light bg-surface-secondary px-3 py-2 text-sm"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-text-secondary">
                  {ROLE_LABELS[line.role]}
                </span>
                {line.visual != null ? (
                  <span
                    data-testid="voice-transcript-visual-badge"
                    className="inline-flex w-fit items-center gap-1 rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary"
                  >
                    {line.visual.sources.includes('screen') ? (
                      <Monitor className="size-3" aria-hidden="true" />
                    ) : null}
                    {line.visual.sources.includes('camera') ? (
                      <Camera className="size-3" aria-hidden="true" />
                    ) : null}
                    <span>{visualBadgeLabel(line.visual)}</span>
                  </span>
                ) : null}
                {line.visual?.thumbnail != null ? (
                  <img
                    src={line.visual.thumbnail}
                    alt={visualBadgeLabel(line.visual)}
                    data-testid="voice-transcript-visual-thumb"
                    className="h-10 w-14 rounded-md border border-border-light object-cover"
                  />
                ) : null}
              </span>
              <span dir="auto" className={cn('text-text-primary', !line.final && 'opacity-70')}>
                {line.text}
                {line.final ? null : <span aria-hidden="true">{' \u2026'}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export interface VoiceErrorAlertProps {
  error: string;
  title?: string;
  quotaTitle?: string;
  onRetry?: () => void;
  retryLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * Unified error/quota alert. The daily-minutes cap reads as a warning with its
 * own title; every other failure uses the error variant.
 */
export function VoiceErrorAlert({
  error,
  title,
  quotaTitle,
  onRetry,
  retryLabel = L.retry,
  testId,
  className,
}: VoiceErrorAlertProps) {
  const quota = isQuotaError(error);
  return (
    <Alert variant={quota ? 'warning' : 'error'} data-testid={testId} className={className}>
      <div className="flex flex-col items-start gap-2">
        <span className="font-medium">
          {quota ? (quotaTitle ?? L.quotaTitle) : (title ?? L.errorTitle)}
        </span>
        <span>{error}</span>
        {onRetry ? (
          <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </Alert>
  );
}

export interface VoiceActionBarProps {
  status: VoiceStatus;
  muted?: boolean;
  onToggleMute?: () => void;
  onInterrupt?: () => void;
  onEnd?: () => void;
  endLabel?: string;
  className?: string;
  children?: ReactNode;
}

/** Mute / interrupt / end controls that follow the session status. */
export function VoiceActionBar({
  status,
  muted = false,
  onToggleMute,
  onInterrupt,
  onEnd,
  endLabel = L.endSession,
  className,
  children,
}: VoiceActionBarProps) {
  const active = isVoiceActive(status);
  const canInterrupt = status === 'speaking' || status === 'thinking';
  return (
    <div
      role="group"
      aria-label={L.controls}
      className={cn('flex flex-wrap items-center justify-center gap-2', className)}
    >
      {active && onToggleMute ? (
        <Button
          type="button"
          variant="outline"
          size="default"
          className="min-h-11"
          aria-pressed={muted}
          onClick={onToggleMute}
        >
          {muted ? L.unmute : L.mute}
        </Button>
      ) : null}
      {canInterrupt && onInterrupt ? (
        <Button
          type="button"
          variant="outline"
          size="default"
          className="min-h-11"
          onClick={onInterrupt}
        >
          {L.bargeIn}
        </Button>
      ) : null}
      {onEnd ? (
        <Button type="button" variant="outline" size="default" className="min-h-11" onClick={onEnd}>
          {endLabel}
        </Button>
      ) : null}
      {children}
    </div>
  );
}
