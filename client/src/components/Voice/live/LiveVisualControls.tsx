/* eslint-disable no-nested-ternary -- compact live visual status branches */
import { Button } from '@librechat/client';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Eye,
  EyeOff,
  Monitor,
  MonitorOff,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import type { LiveVisualHandle } from './useLiveVisual';
import { LIVE_LABELS as L, liveErrorMessage, liveSourceLabel } from './labels';
import { cn } from '~/utils';

export interface LiveVisualControlsProps {
  live: LiveVisualHandle;
  className?: string;
}

/**
 * Camera / screen-share toggles, live preview thumbnail, privacy status and
 * permission errors for the Diya session. Controls are native buttons with
 * aria-pressed so keyboard and screen-reader users get the same state.
 */
export default function LiveVisualControls({ live, className }: LiveVisualControlsProps) {
  const { camera, screen, error } = live;
  const cameraLive = camera.status === 'live';
  const screenLive = screen.status === 'live';
  const anyLive = cameraLive || screenLive;
  const requestingCamera = camera.status === 'requesting';
  const requestingScreen = screen.status === 'requesting';
  const requesting = requestingCamera || requestingScreen;

  const preview =
    screenLive && screen.frame != null
      ? screen.frame
      : cameraLive && camera.frame != null
        ? camera.frame
        : null;

  const statusText =
    cameraLive && screenLive
      ? L.statusBoth
      : screenLive
        ? L.statusScreen
        : cameraLive
          ? L.statusCamera
          : requestingScreen
            ? L.requestingScreen
            : requestingCamera
              ? L.requestingCamera
              : null;

  const unsupported = [
    !live.cameraSupported ? L.cameraUnsupported : null,
    !live.screenSupported ? L.screenUnsupported : null,
  ].filter((message): message is string => message != null);

  return (
    <section
      aria-label={L.controls}
      data-testid="voice-live-controls"
      className={cn('flex flex-col items-center gap-2', className)}
    >
      <div
        role="group"
        aria-label={L.controls}
        className="flex flex-wrap items-center justify-center gap-2"
      >
        <Button
          type="button"
          variant={cameraLive ? 'default' : 'outline'}
          size="sm"
          className="min-h-11 gap-2"
          aria-pressed={cameraLive}
          aria-label={cameraLive ? L.cameraStop : L.cameraStart}
          disabled={!live.cameraSupported || requestingCamera}
          onClick={live.toggleCamera}
          data-testid="voice-live-camera-toggle"
        >
          {cameraLive ? (
            <CameraOff className="size-4" aria-hidden="true" />
          ) : (
            <Camera className="size-4" aria-hidden="true" />
          )}
          <span>{cameraLive ? L.cameraStop : L.cameraStart}</span>
        </Button>

        <Button
          type="button"
          variant={screenLive ? 'default' : 'outline'}
          size="sm"
          className="min-h-11 gap-2"
          aria-pressed={screenLive}
          aria-label={screenLive ? L.screenStop : L.screenStart}
          disabled={!live.screenSupported || requestingScreen}
          onClick={live.toggleScreen}
          data-testid="voice-live-screen-toggle"
        >
          {screenLive ? (
            <MonitorOff className="size-4" aria-hidden="true" />
          ) : (
            <Monitor className="size-4" aria-hidden="true" />
          )}
          <span>{screenLive ? L.screenStop : L.screenStart}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 gap-2"
          aria-label={L.snapshot}
          disabled={!anyLive}
          onClick={() => void live.captureNow()}
          data-testid="voice-live-snapshot"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          <span>{L.snapshot}</span>
        </Button>

        {anyLive && live.togglePause ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 gap-2"
            aria-pressed={live.paused === true}
            aria-label={live.paused ? L.resume : L.pause}
            onClick={live.togglePause}
            data-testid="voice-live-pause-toggle"
          >
            {live.paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
            <span>{live.paused ? L.resume : L.pause}</span>
          </Button>
        ) : null}

        {anyLive && live.toggleBlur ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 gap-2"
            aria-pressed={live.blurred === true}
            aria-label={live.blurred ? L.unblur : L.blur}
            onClick={live.toggleBlur}
            data-testid="voice-live-blur-toggle"
          >
            {live.blurred ? (
              <Eye className="size-4" aria-hidden="true" />
            ) : (
              <EyeOff className="size-4" aria-hidden="true" />
            )}
            <span>{live.blurred ? L.unblur : L.blur}</span>
          </Button>
        ) : null}

        {anyLive ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 gap-2"
            aria-label={L.stopAll}
            onClick={live.stopAll}
            data-testid="voice-live-stop-all"
          >
            <Square className="size-4" aria-hidden="true" />
            <span>{L.stopAll}</span>
          </Button>
        ) : null}
      </div>

      {unsupported.length > 0 ? (
        <p data-testid="voice-live-unsupported" className="text-xs text-text-secondary">
          {unsupported.join(' ')}
        </p>
      ) : null}

      {error != null ? (
        <div
          role="alert"
          data-testid="voice-live-error"
          className="flex w-full max-w-md flex-wrap items-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
        >
          <AlertCircle className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="min-w-0 flex-1">{liveErrorMessage(error.source, error.code)}</span>
          {error.code !== 'unsupported' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => {
                void (error.source === 'camera' ? live.startCamera() : live.startScreen());
              }}
            >
              {L.retry}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={live.dismissError}
          >
            {L.dismiss}
          </Button>
        </div>
      ) : null}

      {statusText != null ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="voice-live-status"
          className="flex items-center justify-center gap-2 text-xs text-text-secondary"
        >
          {anyLive ? (
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-current text-text-primary motion-safe:animate-pulse"
            />
          ) : null}
          <span>{statusText}</span>
        </p>
      ) : null}

      {anyLive && live.paused === true ? (
        <p
          role="status"
          data-testid="voice-live-paused"
          className="text-xs font-medium text-text-primary"
        >
          {L.paused}
        </p>
      ) : null}

      {anyLive || requesting ? (
        <p data-testid="voice-live-privacy" className="text-xs text-text-secondary">
          {L.privacy}
        </p>
      ) : null}

      {preview != null ? (
        <figure
          data-testid="voice-live-preview"
          className="flex items-center gap-2 rounded-lg border border-border-light bg-surface-secondary p-2"
        >
          <img
            src={preview.dataUrl}
            alt={preview.source === 'screen' ? L.previewScreen : L.previewCamera}
            className={cn(
              'h-16 w-24 rounded-md border border-border-light object-cover transition-[filter] duration-150 motion-reduce:transition-none',
              live.blurred === true && 'blur-md',
            )}
          />
          <figcaption
            data-testid="voice-live-preview-source"
            className="text-xs font-medium text-text-primary"
          >
            {liveSourceLabel(preview.source)}
          </figcaption>
        </figure>
      ) : null}
    </section>
  );
}
