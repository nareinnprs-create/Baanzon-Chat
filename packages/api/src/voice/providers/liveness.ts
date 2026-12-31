/**
 * Shared provider liveness helpers: clean error codes and a timeout+signal
 * link so callers can abort an in-flight request and providers can report
 * whether a failure was a timeout, a caller abort, or an upstream error.
 */
export type VoiceProviderErrorCode = 'timeout' | 'aborted' | 'network' | 'http' | 'closed';

export class VoiceProviderError extends Error {
  readonly code: VoiceProviderErrorCode;
  readonly status?: number;
  /** Partial output produced before the failure (e.g. streamed LLM text). */
  readonly partial?: string;

  constructor(
    code: VoiceProviderErrorCode,
    message: string,
    opts?: { status?: number; partial?: string },
  ) {
    super(message);
    this.name = 'VoiceProviderError';
    this.code = code;
    this.status = opts?.status;
    this.partial = opts?.partial;
  }
}

export interface LinkedAbort {
  signal: AbortSignal;
  timedOut: () => boolean;
  aborted: () => boolean;
  cleanup: () => void;
}

/** Creates a signal aborted by the parent signal or after `timeoutMs`. */
export function linkAbortSignal(timeoutMs?: number, parent?: AbortSignal): LinkedAbort {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const onParentAbort = () => controller.abort();
  if (parent?.aborted) {
    controller.abort();
  } else {
    parent?.addEventListener('abort', onParentAbort, { once: true });
  }
  if (timeoutMs != null && timeoutMs > 0 && !controller.signal.aborted) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timer.unref?.();
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    aborted: () => controller.signal.aborted,
    cleanup: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      parent?.removeEventListener('abort', onParentAbort);
    },
  };
}
