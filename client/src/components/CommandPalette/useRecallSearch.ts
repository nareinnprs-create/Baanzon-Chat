import { useCallback, useEffect, useRef, useState } from 'react';
import { apiBaseUrl, request } from 'librechat-data-provider';
import type { TRecallHit, TRecallResponse } from 'librechat-data-provider';

export interface RecallAnswerResponse {
  answer: string;
  hits: TRecallHit[];
}

/**
 * Cross-chat recall for the palette's Ask tab. Plain `request` rather than the
 * chat popover's react-query hooks so the palette stays renderable in isolation
 * and no request fires until the Ask tab actually has a query.
 */
export function useRecallSearch({ query, enabled }: { query: string; enabled: boolean }) {
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState('');
  const [hits, setHits] = useState<TRecallHit[]>([]);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [answer, setAnswer] = useState<RecallAnswerResponse | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);
  const [answerError, setAnswerError] = useState<Error | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!enabled || trimmed.length < 2) {
      setDebounced('');
      return;
    }
    const timer = window.setTimeout(() => setDebounced(trimmed), 300);
    return () => window.clearTimeout(timer);
  }, [trimmed, enabled]);

  useEffect(() => {
    if (!enabled || debounced.length < 2) {
      setHits([]);
      setError(null);
      setIsFetching(false);
      return;
    }
    const id = ++requestId.current;
    setIsFetching(true);
    setError(null);
    request
      .get(`${apiBaseUrl()}/api/recall?q=${encodeURIComponent(debounced)}`)
      .then((response) => {
        if (id !== requestId.current) {
          return;
        }
        setHits(((response as TRecallResponse | undefined)?.hits ?? []) as TRecallHit[]);
      })
      .catch((cause: unknown) => {
        if (id !== requestId.current) {
          return;
        }
        setError(cause instanceof Error ? cause : new Error(String(cause)));
        setHits([]);
      })
      .finally(() => {
        if (id === requestId.current) {
          setIsFetching(false);
        }
      });
  }, [debounced, enabled, reloadKey]);

  useEffect(() => {
    setAnswer(null);
    setAnswerError(null);
  }, [trimmed]);

  const resetAnswer = useCallback(() => {
    setAnswer(null);
    setAnswerError(null);
  }, []);

  const ask = useCallback(async (value: string) => {
    const next = value.trim();
    if (next.length < 2) {
      return;
    }
    setIsAnswering(true);
    setAnswerError(null);
    setAnswer(null);
    try {
      const response = (await request.post(`${apiBaseUrl()}/api/recall/answer`, {
        query: next,
      })) as Partial<RecallAnswerResponse> | undefined;
      setAnswer({
        answer: response?.answer ?? '',
        hits: (response?.hits ?? []) as TRecallHit[],
      });
    } catch (cause: unknown) {
      setAnswerError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setIsAnswering(false);
    }
  }, []);

  const refetch = useCallback(() => setReloadKey((key) => key + 1), []);

  return {
    hits,
    isFetching,
    error,
    refetch,
    answer,
    isAnswering,
    answerError,
    ask,
    resetAnswer,
  };
}

export default useRecallSearch;
