import { useMutation, useQuery } from '@tanstack/react-query';
import { apiBaseUrl, dataService, request } from 'librechat-data-provider';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import type { TRecallHit, TRecallResponse } from 'librechat-data-provider';

/** X8 cross-chat recall — GET /api/recall?q= (signed-in, user-scoped Meili hits). */
export type { TRecallResponse };

/** POST /api/recall/answer — AI synthesis over the top recall hits. */
export interface TRecallAnswerResponse {
  answer: string;
  hits: TRecallHit[];
}

export const useRecallQuery = (
  q: string,
  options?: { enabled?: boolean },
): UseQueryResult<TRecallResponse, Error> =>
  useQuery<TRecallResponse, Error>(
    ['recall', q],
    async () => {
      const response = await dataService.recallSearch(q);
      return { hits: (response.hits ?? []) as TRecallHit[] };
    },
    {
      enabled: (options?.enabled ?? true) && q.trim().length >= 2,
      staleTime: 30000,
    },
  );

export const useRecallAnswerMutation = (): UseMutationResult<
  TRecallAnswerResponse,
  Error,
  string
> =>
  useMutation<TRecallAnswerResponse, Error, string>(async (query: string) => {
    const response = (await request.post(`${apiBaseUrl()}/api/recall/answer`, {
      query,
    })) as TRecallAnswerResponse;
    return {
      answer: response?.answer ?? '',
      hits: (response?.hits ?? []) as TRecallHit[],
    };
  });
