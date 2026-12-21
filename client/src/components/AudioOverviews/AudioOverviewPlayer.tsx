/* eslint-disable jsx-a11y/media-has-caption */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { Download, Pause, Play, RefreshCw, Share2, Trash2 } from 'lucide-react';
import { Alert, Button, Chip, ConfirmDialog, Slider, Spinner } from '@librechat/client';
import type { AudioOverviewsClient } from './api';
import type { AudioOverview } from './types';
import { formatAudioTime, formatPlaybackRate, getActiveSegmentIndex } from './sync';
import { AUDIO_OVERVIEW_PLAYBACK_RATES } from './types';
import { useAudioOverviewLocalize } from './labels';
import { audioOverviewPlaybackAtom } from './atoms';
import { cn } from '~/utils';

export interface AudioOverviewPlayerProps {
  overview: AudioOverview;
  client: AudioOverviewsClient;
  onDeleted?: (id: string) => void;
  onUpdated?: (overview: AudioOverview) => void;
}

const SOURCE_LABEL_KEYS = {
  chat: 'sourceChat',
  project: 'sourceProject',
  knowledge: 'sourceKnowledge',
  paste: 'sourcePaste',
} as const;

const STYLE_LABEL_KEYS = {
  conversational: 'styleConversational',
  educational: 'styleEducational',
  news: 'styleNews',
  debate: 'styleDebate',
} as const;

const LENGTH_LABEL_KEYS = {
  short: 'lengthShort',
  medium: 'lengthMedium',
  long: 'lengthLong',
} as const;

function downloadExtension(mime: string): string {
  const normalized = String(mime || '').toLowerCase();
  if (normalized.includes('mpeg') || normalized.includes('mp3')) {
    return 'mp3';
  }
  if (normalized.includes('wav')) {
    return 'wav';
  }
  if (normalized.includes('ogg')) {
    return 'ogg';
  }
  if (normalized.includes('webm')) {
    return 'webm';
  }
  return 'bin';
}

/**
 * Player for one audio overview: authenticated blob playback, play/pause,
 * seek, speed, download/share/delete/regenerate, and a transcript whose active
 * segment stays in sync with the audio and can be clicked to seek.
 */
export default function AudioOverviewPlayer({
  overview,
  client,
  onDeleted,
  onUpdated,
}: AudioOverviewPlayerProps) {
  const t = useAudioOverviewLocalize();
  const tRef = useRef(t);
  tRef.current = t;
  const [playback, setPlayback] = useAtom(audioOverviewPlaybackAtom);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const loadedBlobRef = useRef<Blob | null>(null);
  const segmentRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'regenerate' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  const isCurrent = playback.overviewId === overview.id;
  const currentTime = isCurrent ? playback.currentTime : 0;
  const duration =
    isCurrent && playback.duration > 0 ? playback.duration : overview.audioDurationMs / 1000;
  const rate = isCurrent ? playback.rate : 1;
  const isPlaying = isCurrent ? playback.isPlaying : false;
  const activeIndex = isCurrent ? playback.activeSegmentIndex : -1;

  const sourceIndex = useMemo(() => {
    const map = new Map<string, number>();
    overview.sources.forEach((source, index) => map.set(source.id, index + 1));
    return map;
  }, [overview.sources]);

  useEffect(() => {
    setPlayback({
      overviewId: overview.id,
      isPlaying: false,
      currentTime: 0,
      duration: overview.audioDurationMs > 0 ? overview.audioDurationMs / 1000 : 0,
      rate: 1,
      activeSegmentIndex: -1,
    });
    setActionError(null);
    setLoadError(null);
    setShareStatus('idle');
    setConfirmDelete(false);
  }, [overview.id, overview.updatedAt, overview.audioDurationMs, setPlayback]);

  useEffect(() => {
    let cancelled = false;
    setLoadingAudio(true);
    setLoadError(null);
    loadedBlobRef.current = null;
    if (blobUrlRef.current != null) {
      URL.revokeObjectURL?.(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setAudioSrc(null);
    client
      .fetchAudio(overview.id)
      .then((blob) => {
        if (cancelled) {
          return;
        }
        loadedBlobRef.current = blob;
        const createObjectURL =
          typeof URL.createObjectURL === 'function' ? URL.createObjectURL.bind(URL) : null;
        const url = createObjectURL ? createObjectURL(blob) : client.streamUrl(overview.id);
        if (createObjectURL) {
          blobUrlRef.current = url;
        }
        setAudioSrc(url);
        setLoadingAudio(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setLoadingAudio(false);
        setLoadError(tRef.current('audioLoadFailed'));
      });
    return () => {
      cancelled = true;
    };
  }, [client, overview.id, overview.updatedAt]);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current != null) {
        URL.revokeObjectURL?.(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = rate;
    }
  }, [audioSrc, rate]);

  useEffect(() => {
    if (activeIndex < 0) {
      return;
    }
    const node = segmentRefs.current[activeIndex];
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const syncFromAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    const time = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const audioDuration =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : overview.audioDurationMs / 1000;
    setPlayback((prev) => ({
      ...prev,
      overviewId: overview.id,
      currentTime: time,
      duration: audioDuration,
      activeSegmentIndex: getActiveSegmentIndex(
        overview.segments,
        time,
        audioDuration,
        overview.audioDurationMs,
      ),
    }));
  }, [overview.id, overview.segments, overview.audioDurationMs, setPlayback]);

  const seekTo = useCallback(
    (seconds: number) => {
      const max = duration > 0 ? duration : overview.audioDurationMs / 1000;
      const clamped = Math.max(0, Math.min(seconds, max > 0 ? max : 0));
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = clamped;
      }
      setPlayback((prev) => ({
        ...prev,
        overviewId: overview.id,
        currentTime: clamped,
        duration: max,
        activeSegmentIndex: getActiveSegmentIndex(
          overview.segments,
          clamped,
          max,
          overview.audioDurationMs,
        ),
      }));
    },
    [duration, overview.id, overview.segments, overview.audioDurationMs, setPlayback],
  );

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || loadingAudio || audioSrc == null) {
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setLoadError(t('audioPlaybackError'));
      }
    } else {
      audio.pause();
    }
  };

  const handleRateChange = (nextRate: number) => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = nextRate;
    }
    setPlayback((prev) => ({
      ...prev,
      overviewId: overview.id,
      rate: nextRate,
    }));
  };

  const handleRegenerate = async () => {
    if (busyAction != null) {
      return;
    }
    setBusyAction('regenerate');
    setActionError(null);
    try {
      const updated = await client.regenerate(overview.id, {
        style: overview.style,
        length: overview.length,
        language: overview.language,
      });
      onUpdated?.(updated);
    } catch (caught) {
      setActionError(
        caught instanceof Error && caught.message ? caught.message : t('regenerateFailed'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    if (busyAction != null) {
      return;
    }
    setBusyAction('delete');
    setActionError(null);
    try {
      await client.remove(overview.id);
      setConfirmDelete(false);
      onDeleted?.(overview.id);
    } catch (caught) {
      setConfirmDelete(false);
      setActionError(
        caught instanceof Error && caught.message ? caught.message : t('deleteFailed'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async () => {
    try {
      const blob = loadedBlobRef.current ?? (await client.fetchAudio(overview.id));
      if (typeof URL.createObjectURL !== 'function') {
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${overview.title || 'audio-overview'}.${downloadExtension(
        overview.audioMime,
      )}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL?.(url);
    } catch {
      setActionError(t('downloadFailed'));
    }
  };

  const handleShare = async () => {
    setShareStatus('idle');
    const url = typeof window !== 'undefined' ? window.location.href : '';
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    try {
      if (nav && typeof nav.share === 'function') {
        await nav.share({
          title: overview.title,
          text: overview.description || overview.title,
          url,
        });
        return;
      }
      if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
        await nav.clipboard.writeText(url);
        setShareStatus('copied');
        return;
      }
      setShareStatus('failed');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        return;
      }
      setShareStatus('failed');
    }
  };

  const sliderMax = duration > 0 ? duration : Math.max(1, overview.audioDurationMs / 1000);
  const sliderValue = Math.min(Math.max(0, currentTime), sliderMax);
  let playbackIcon = <Play className="size-4" aria-hidden="true" />;
  if (loadingAudio) {
    playbackIcon = <Spinner className="size-4" aria-hidden="true" />;
  } else if (isPlaying) {
    playbackIcon = <Pause className="size-4" aria-hidden="true" />;
  }

  return (
    <article
      aria-label={overview.title}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border-light bg-surface-secondary p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight text-text-primary">
            {overview.title}
          </h2>
          {overview.description ? (
            <p className="mt-1 text-pretty text-sm text-text-secondary">{overview.description}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Chip>{t(SOURCE_LABEL_KEYS[overview.sourceType])}</Chip>
            <Chip>{t(STYLE_LABEL_KEYS[overview.style])}</Chip>
            <Chip>{t(LENGTH_LABEL_KEYS[overview.length])}</Chip>
            <Chip>{overview.language.toUpperCase()}</Chip>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRegenerate}
            disabled={busyAction != null}
            aria-label={t('regenerate')}
          >
            {busyAction === 'regenerate' ? (
              <Spinner className="size-4" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-4" aria-hidden="true" />
            )}
            {busyAction === 'regenerate' ? t('regenerating') : t('regenerate')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownload}
            disabled={busyAction != null}
            aria-label={t('download')}
          >
            <Download className="size-4" aria-hidden="true" />
            {t('download')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleShare}
            disabled={busyAction != null}
            aria-label={t('share')}
          >
            <Share2 className="size-4" aria-hidden="true" />
            {t('share')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmDelete(true)}
            disabled={busyAction != null}
            aria-label={t('delete')}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            {t('delete')}
          </Button>
        </div>
      </header>

      {loadError != null ? <Alert variant="error">{loadError}</Alert> : null}
      {actionError != null ? <Alert variant="error">{actionError}</Alert> : null}

      <div className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-primary p-3">
        <audio
          ref={audioRef}
          src={audioSrc ?? undefined}
          preload="metadata"
          data-testid="audio-overview-audio"
          onLoadedMetadata={syncFromAudio}
          onTimeUpdate={syncFromAudio}
          onPlay={() =>
            setPlayback((prev) => ({ ...prev, overviewId: overview.id, isPlaying: true }))
          }
          onPause={() =>
            setPlayback((prev) => ({ ...prev, overviewId: overview.id, isPlaying: false }))
          }
          onEnded={() =>
            setPlayback((prev) => ({ ...prev, overviewId: overview.id, isPlaying: false }))
          }
          onError={() => setLoadError(t('audioPlaybackError'))}
        />
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="default"
            size="icon"
            onClick={togglePlay}
            disabled={loadingAudio || audioSrc == null}
            aria-label={isPlaying ? t('pause') : t('play')}
          >
            {playbackIcon}
          </Button>
          <span className="shrink-0 text-xs tabular-nums text-text-secondary">
            {`${formatAudioTime(currentTime)} / ${formatAudioTime(sliderMax)}`}
          </span>
          <div className="min-w-0 flex-1">
            <Slider
              aria-label={t('seekLabel')}
              value={[sliderValue]}
              min={0}
              max={sliderMax}
              step={0.1}
              onValueChange={(values) => seekTo(values[0] ?? 0)}
              disabled={loadingAudio || audioSrc == null}
            />
          </div>
          <select
            aria-label={t('speedLabel')}
            value={String(rate)}
            onChange={(event) => handleRateChange(Number(event.target.value))}
            disabled={loadingAudio || audioSrc == null}
            className="h-8 rounded-md border border-border-light bg-surface-primary px-2 text-xs text-text-primary"
          >
            {AUDIO_OVERVIEW_PLAYBACK_RATES.map((option) => (
              <option key={option} value={String(option)}>
                {formatPlaybackRate(option)}
              </option>
            ))}
          </select>
        </div>
        {shareStatus === 'copied' ? (
          <p role="status" className="text-xs text-status-success">
            {t('shareCopied')}
          </p>
        ) : null}
        {shareStatus === 'failed' ? (
          <p role="alert" className="text-xs text-status-error">
            {t('shareFailed')}
          </p>
        ) : null}
      </div>

      <section aria-label={t('transcriptHeading')} className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{t('transcriptHeading')}</h3>
        <ol className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
          {overview.segments.map((segment, index) => {
            const active = index === activeIndex;
            return (
              <li key={`${segment.startMs}-${index}`}>
                <button
                  type="button"
                  ref={(node) => {
                    segmentRefs.current[index] = node;
                  }}
                  onClick={() => seekTo(segment.startMs / 1000)}
                  aria-current={active ? 'true' : undefined}
                  data-testid={`audio-overview-segment-${index}`}
                  className={cn(
                    'flex w-full flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    active
                      ? 'border-border-medium bg-surface-tertiary text-text-primary'
                      : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {segment.speaker === 'host' ? t('speakerHost') : t('speakerGuest')}
                  </span>
                  <span>{segment.text}</span>
                  {segment.citations && segment.citations.length > 0 ? (
                    <span className="flex flex-wrap gap-1">
                      {segment.citations.map((citationId) => {
                        const position = sourceIndex.get(citationId);
                        return position != null ? (
                          <span
                            key={citationId}
                            className="rounded bg-surface-primary px-1 text-[10px] text-text-secondary"
                          >
                            {`[${position}]`}
                          </span>
                        ) : null;
                      })}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {overview.sources.length > 0 ? (
        <section aria-label={t('sourcesHeading')} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text-primary">{t('sourcesHeading')}</h3>
          <ul className="flex flex-col gap-1.5">
            {overview.sources.map((source, index) => (
              <li
                key={source.id}
                className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-xs text-text-secondary"
              >
                <div className="flex items-start gap-2">
                  <span className="font-semibold text-text-primary">{`[${index + 1}]`}</span>
                  <div className="min-w-0">
                    {source.url ? (
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-text-primary underline-offset-2 hover:underline"
                      >
                        {source.title}
                      </a>
                    ) : (
                      <p className="font-medium text-text-primary">{source.title}</p>
                    )}
                    {source.snippet ? (
                      <p className="mt-0.5 line-clamp-2">{source.snippet}</p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('deleteTitle')}
        description={t('deleteDescription')}
        confirmLabel={t('confirmDelete')}
        destructive={true}
        loading={busyAction === 'delete'}
        onConfirm={handleDelete}
      />
    </article>
  );
}
