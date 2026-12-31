import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import type {
  LiveVisualAttachment,
  LiveVisualError,
  LiveVisualFrame,
  LiveVisualSource,
  LiveVisualSourceState,
  LiveVisualStatus,
} from './types';
import {
  captureVideoFrame,
  isLiveVisualSupported,
  LIVE_VISUAL_DEFAULTS,
  requestVisualStream,
  stopMediaStream,
} from './capture';
import { liveCameraStateAtom, liveScreenStateAtom, resetLiveVisualAtom } from './atoms';

export interface UseLiveVisualOptions {
  /** How often a fresh frame is captured while a source is live. */
  captureIntervalMs?: number;
  /** Longest edge of a captured frame, in pixels. */
  maxEdge?: number;
  /** JPEG quality 0.1..1. */
  quality?: number;
  /** Maximum frames attached to one voice turn. */
  maxFrames?: number;
}

export interface LiveVisualHandle {
  camera: LiveVisualSourceState;
  screen: LiveVisualSourceState;
  cameraSupported: boolean;
  screenSupported: boolean;
  /** Latest captured frame per live source (screen first, then camera). */
  frames: LiveVisualFrame[];
  error: LiveVisualError | null;
  startCamera: () => Promise<void>;
  stopCamera: () => void;
  toggleCamera: () => void;
  startScreen: () => Promise<void>;
  stopScreen: () => void;
  toggleScreen: () => void;
  stopAll: () => void;
  captureNow: () => Promise<void>;
  dismissError: () => void;
  getAttachment: () => LiveVisualAttachment | null;
  /** Capture is paused: no new frames are sent with turns. */
  paused?: boolean;
  /** Preview is blurred for shoulder-surfing privacy. */
  blurred?: boolean;
  togglePause?: () => void;
  toggleBlur?: () => void;
}

const OFF_STATE: LiveVisualSourceState = { status: 'off', error: null, frame: null };
const SOURCES: readonly LiveVisualSource[] = ['camera', 'screen'];
const ATTACHMENT_ORDER: readonly LiveVisualSource[] = ['screen', 'camera'];

/**
 * Owns camera and screen-share streams for a voice session: permission
 * requests, off-DOM video elements, periodic + manual frame capture, track
 * cleanup on stop/unmount/error, and the latest frames attached to a turn.
 */
export function useLiveVisual(options: UseLiveVisualOptions = {}): LiveVisualHandle {
  const captureIntervalMs = Math.max(
    250,
    options.captureIntervalMs ?? LIVE_VISUAL_DEFAULTS.captureIntervalMs,
  );
  const maxEdge = options.maxEdge ?? LIVE_VISUAL_DEFAULTS.maxEdge;
  const quality = options.quality ?? LIVE_VISUAL_DEFAULTS.quality;
  const maxFrames = options.maxFrames ?? LIVE_VISUAL_DEFAULTS.maxFrames;

  const camera = useAtomValue(liveCameraStateAtom);
  const screen = useAtomValue(liveScreenStateAtom);
  const setCameraAtom = useSetAtom(liveCameraStateAtom);
  const setScreenAtom = useSetAtom(liveScreenStateAtom);
  const resetAtoms = useSetAtom(resetLiveVisualAtom);

  const streamsRef = useRef<Record<LiveVisualSource, MediaStream | null>>({
    camera: null,
    screen: null,
  });
  const videosRef = useRef<Record<LiveVisualSource, HTMLVideoElement | null>>({
    camera: null,
    screen: null,
  });
  const endedHandlersRef = useRef<Record<LiveVisualSource, (() => void) | null>>({
    camera: null,
    screen: null,
  });
  const framesRef = useRef<Record<LiveVisualSource, LiveVisualFrame | null>>({
    camera: null,
    screen: null,
  });
  const statusRef = useRef<Record<LiveVisualSource, LiveVisualStatus>>({
    camera: 'off',
    screen: 'off',
  });
  const generationRef = useRef<Record<LiveVisualSource, number>>({ camera: 0, screen: 0 });
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const frameCounterRef = useRef(0);
  const mountedRef = useRef(true);
  const [paused, setPaused] = useState(false);
  const [blurred, setBlurred] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const configRef = useRef({ captureIntervalMs, maxEdge, quality, maxFrames });
  configRef.current = { captureIntervalMs, maxEdge, quality, maxFrames };

  const setSource = useCallback(
    (source: LiveVisualSource, next: LiveVisualSourceState) => {
      statusRef.current[source] = next.status;
      if (source === 'camera') {
        setCameraAtom(next);
      } else {
        setScreenAtom(next);
      }
    },
    [setCameraAtom, setScreenAtom],
  );

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const captureSource = useCallback(
    (source: LiveVisualSource): LiveVisualFrame | null => {
      const video = videosRef.current[source];
      const stream = streamsRef.current[source];
      if (video == null || stream == null || pausedRef.current) {
        return null;
      }
      frameCounterRef.current += 1;
      const frame = captureVideoFrame(video, source, {
        maxEdge: configRef.current.maxEdge,
        quality: configRef.current.quality,
        id: `${source}-${Date.now()}-${frameCounterRef.current}`,
      });
      if (frame == null) {
        return null;
      }
      framesRef.current[source] = frame;
      setSource(source, { status: 'live', error: null, frame });
      return frame;
    },
    [setSource],
  );

  const ensureTimer = useCallback(() => {
    if (timerRef.current !== null) {
      return;
    }
    timerRef.current = setInterval(() => {
      if (pausedRef.current) {
        return;
      }
      for (const source of SOURCES) {
        if (streamsRef.current[source] != null) {
          captureSource(source);
        }
      }
    }, configRef.current.captureIntervalMs);
  }, [captureSource]);

  /** Stops tracks, detaches the video element and invalidates pending starts. */
  const releaseSource = useCallback(
    (source: LiveVisualSource) => {
      generationRef.current[source] += 1;
      const stream = streamsRef.current[source];
      const video = videosRef.current[source];
      const handler = endedHandlersRef.current[source];
      if (stream != null && handler != null) {
        stream.getTracks().forEach((track) => {
          try {
            if (typeof track.removeEventListener === 'function') {
              track.removeEventListener('ended', handler);
            }
          } catch {
            /* track already released */
          }
        });
      }
      stopMediaStream(stream);
      if (video != null) {
        try {
          video.pause();
          video.srcObject = null;
        } catch {
          /* already paused or released */
        }
      }
      streamsRef.current[source] = null;
      videosRef.current[source] = null;
      endedHandlersRef.current[source] = null;
      framesRef.current[source] = null;
      const other: LiveVisualSource = source === 'camera' ? 'screen' : 'camera';
      if (streamsRef.current[other] == null) {
        clearTimer();
      }
    },
    [clearTimer],
  );

  const startSource = useCallback(
    async (source: LiveVisualSource) => {
      const current = statusRef.current[source];
      if (current === 'live' || current === 'requesting') {
        return;
      }
      if (!isLiveVisualSupported(source)) {
        setSource(source, { status: 'error', error: 'unsupported', frame: null });
        return;
      }
      const generation = generationRef.current[source];
      setSource(source, { status: 'requesting', error: null, frame: null });

      const result = await requestVisualStream(source);
      if (!mountedRef.current || generationRef.current[source] !== generation) {
        if (result.ok) {
          stopMediaStream(result.stream);
        }
        return;
      }
      if (!result.ok) {
        setSource(source, { status: 'error', error: result.code, frame: null });
        return;
      }

      const stream = result.stream;
      streamsRef.current[source] = stream;
      const handleEnded = () => {
        if (!mountedRef.current || streamsRef.current[source] !== stream) {
          return;
        }
        releaseSource(source);
        setSource(source, OFF_STATE);
      };
      endedHandlersRef.current[source] = handleEnded;
      stream.getTracks().forEach((track) => {
        try {
          if (typeof track.addEventListener === 'function') {
            track.addEventListener('ended', handleEnded);
          }
        } catch {
          /* older track implementations */
        }
      });

      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      try {
        video.srcObject = stream;
      } catch {
        /* older browsers expose srcObject only on the element prototype */
      }
      videosRef.current[source] = video;

      const tryCapture = () => {
        if (!mountedRef.current || streamsRef.current[source] !== stream) {
          return;
        }
        captureSource(source);
      };
      try {
        if (typeof video.addEventListener === 'function') {
          video.addEventListener('loadedmetadata', tryCapture, { once: true });
          video.addEventListener('canplay', tryCapture, { once: true });
        }
        const played = video.play();
        if (played != null && typeof played.catch === 'function') {
          played.catch(() => undefined);
        }
      } catch {
        /* metadata listeners are best-effort; the interval still captures */
      }

      setSource(source, { status: 'live', error: null, frame: null });
      ensureTimer();
      tryCapture();
    },
    [captureSource, ensureTimer, releaseSource, setSource],
  );

  const stopSource = useCallback(
    (source: LiveVisualSource) => {
      releaseSource(source);
      setSource(source, OFF_STATE);
    },
    [releaseSource, setSource],
  );

  const startCamera = useCallback(() => startSource('camera'), [startSource]);
  const startScreen = useCallback(() => startSource('screen'), [startSource]);
  const stopCamera = useCallback(() => stopSource('camera'), [stopSource]);
  const stopScreen = useCallback(() => stopSource('screen'), [stopSource]);

  const toggleCamera = useCallback(() => {
    const current = statusRef.current.camera;
    if (current === 'live' || current === 'requesting') {
      stopSource('camera');
    } else {
      void startSource('camera');
    }
  }, [startSource, stopSource]);

  const toggleScreen = useCallback(() => {
    const current = statusRef.current.screen;
    if (current === 'live' || current === 'requesting') {
      stopSource('screen');
    } else {
      void startSource('screen');
    }
  }, [startSource, stopSource]);

  const stopAll = useCallback(() => {
    releaseSource('camera');
    releaseSource('screen');
    clearTimer();
    setPaused(false);
    setSource('camera', OFF_STATE);
    setSource('screen', OFF_STATE);
  }, [clearTimer, releaseSource, setSource]);

  const togglePause = useCallback(() => setPaused((value) => !value), []);
  const toggleBlur = useCallback(() => setBlurred((value) => !value), []);

  const captureNow = useCallback(async () => {
    for (const source of SOURCES) {
      if (streamsRef.current[source] != null) {
        captureSource(source);
      }
    }
  }, [captureSource]);

  const dismissError = useCallback(() => {
    for (const source of SOURCES) {
      if (statusRef.current[source] === 'error') {
        setSource(source, OFF_STATE);
      }
    }
  }, [setSource]);

  const getAttachment = useCallback((): LiveVisualAttachment | null => {
    if (pausedRef.current) {
      return null;
    }
    const frames = ATTACHMENT_ORDER.map((source) => framesRef.current[source]).filter(
      (frame): frame is LiveVisualFrame => frame != null,
    );
    if (frames.length === 0) {
      return null;
    }
    const limited = frames.slice(0, configRef.current.maxFrames);
    const sources: LiveVisualSource[] = [];
    for (const frame of limited) {
      if (!sources.includes(frame.source)) {
        sources.push(frame.source);
      }
    }
    return {
      frames: limited.map((frame) => ({
        image: frame.dataUrl,
        mimeType: frame.mimeType,
        source: frame.source,
      })),
      sources,
    };
  }, []);

  // Auto-stop camera/screen when the tab is backgrounded so capture never
  // continues unseen; the user re-enables it explicitly on return.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopAll();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [stopAll]);

  useEffect(() => {
    mountedRef.current = true;
    const generation = generationRef.current;
    return () => {
      mountedRef.current = false;
      generation.camera += 1;
      generation.screen += 1;
      releaseSource('camera');
      releaseSource('screen');
      clearTimer();
      resetAtoms();
    };
  }, [clearTimer, releaseSource, resetAtoms]);

  const frames = useMemo(() => {
    const list: LiveVisualFrame[] = [];
    if (screen.frame != null) {
      list.push(screen.frame);
    }
    if (camera.frame != null) {
      list.push(camera.frame);
    }
    return list.slice(0, maxFrames);
  }, [camera.frame, screen.frame, maxFrames]);

  const error = useMemo<LiveVisualError | null>(() => {
    if (screen.status === 'error' && screen.error != null) {
      return { source: 'screen', code: screen.error };
    }
    if (camera.status === 'error' && camera.error != null) {
      return { source: 'camera', code: camera.error };
    }
    return null;
  }, [camera.error, camera.status, screen.error, screen.status]);

  return {
    camera,
    screen,
    cameraSupported: isLiveVisualSupported('camera'),
    screenSupported: isLiveVisualSupported('screen'),
    frames,
    error,
    startCamera,
    stopCamera,
    toggleCamera,
    startScreen,
    stopScreen,
    toggleScreen,
    stopAll,
    captureNow,
    dismissError,
    getAttachment,
    paused,
    blurred,
    togglePause,
    toggleBlur,
  };
}

export default useLiveVisual;
