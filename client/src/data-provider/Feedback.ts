import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiBaseUrl, dataService, QueryKeys, request } from 'librechat-data-provider';
import type {
  TCreateFeedbackReport,
  TFeedbackReportListParams,
  TFeedbackReportsResponse,
  TUpdateFeedbackReport,
} from 'librechat-data-provider';

export type FeedbackModerationAction = 'remove_content' | 'dismiss' | 'resolve';

export interface ModerateFeedbackReportVariables {
  id: string;
  action: FeedbackModerationAction;
  note?: string;
}

/** The signed-in user's own feedback and content reports. */
export function useMyFeedbackReportsQuery() {
  return useQuery<TFeedbackReportsResponse>(
    [QueryKeys.feedback, 'mine'],
    () => dataService.listMyFeedbackReports(),
    { retry: false, refetchOnWindowFocus: false },
  );
}

/** Admin triage queue across all users; disabled until filters are provided. */
export function useAllFeedbackReportsQuery(params?: TFeedbackReportListParams) {
  return useQuery<TFeedbackReportsResponse>(
    [QueryKeys.feedback, 'admin', params?.type, params?.status],
    () => dataService.listAllFeedbackReports(params),
    { enabled: params != null, retry: false, refetchOnWindowFocus: false, keepPreviousData: true },
  );
}

export function useCreateFeedbackReportMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    (payload: TCreateFeedbackReport) => dataService.createFeedbackReport(payload),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.feedback]),
    },
  );
}

export function useUpdateFeedbackStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, patch }: { id: string; patch: TUpdateFeedbackReport }) =>
      dataService.updateFeedbackReportStatus(id, patch),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.feedback]),
    },
  );
}

/** Moderates a report: removes reported message content, dismisses, or resolves it. */
export function useModerateFeedbackReportMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ({ id, action, note }: ModerateFeedbackReportVariables) =>
      request.post(`${apiBaseUrl()}/api/feedback/admin/${encodeURIComponent(id)}/moderate`, {
        action,
        ...(note ? { note } : {}),
      }),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.feedback]),
    },
  );
}
