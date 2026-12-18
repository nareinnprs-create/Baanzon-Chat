import { useMutation } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import type { TRewriteRequest, TRewriteResponse } from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';

/** Signed-in rewrite call: prompt lab and conversation recap share this hook. */
export const useRewriteMutation = (): UseMutationResult<TRewriteResponse, Error, TRewriteRequest> =>
  useMutation((payload: TRewriteRequest) => dataService.rewriteText(payload));
