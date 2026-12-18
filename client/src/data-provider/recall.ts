import { useQuery } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import type { TRecallHit, TRecallResponse } from 'librechat-data-provider';
import type { UseQueryResult } from '@tanstack/react-query';

/** X8 cross-chat recall — GET /api/recall?q= (signed-in, user-scoped Meili hits). */
export type { TRecallResponse };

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
