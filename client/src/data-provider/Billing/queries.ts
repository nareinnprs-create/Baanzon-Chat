import { useEffect } from 'react';
import { getDefaultStore } from 'jotai';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TBillingProductsResponse,
  TBillingSubscriptionResponse,
  TCheckoutRequest,
  TEntitlementPlan,
  TEntitlementResource,
  TGetEntitlementsResponse,
  TPushConfigResponse,
  TPushSubscribeRequest,
  TSetEntitlementRequest,
  TStudentStatusResponse,
  TStudentVerificationRow,
  TStudentVerifyResponse,
} from 'librechat-data-provider';
import type { UseMutationResult, UseQueryOptions } from '@tanstack/react-query';
import { entitlementsAtom } from './atoms';

export const useEntitlements = (
  organizationId?: string,
  config?: UseQueryOptions<TGetEntitlementsResponse>,
): ReturnType<typeof useQuery<TGetEntitlementsResponse>> => {
  const query = useQuery<TGetEntitlementsResponse>(
    [QueryKeys.billing, organizationId],
    () => dataService.getEntitlements(organizationId),
    {
      // Limits gate spend, so a stale-but-present matrix beats a blank one.
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      ...config,
    },
  );

  useEffect(() => {
    if (query.data?.entitlements) {
      getDefaultStore().set(entitlementsAtom, query.data.entitlements);
    }
  }, [query.data]);

  return query;
};

export const useSetEntitlementMutation = (): UseMutationResult<
  Awaited<ReturnType<typeof dataService.setEntitlement>>,
  unknown,
  { plan: TEntitlementPlan; resource: TEntitlementResource; payload: TSetEntitlementRequest },
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ plan, resource, payload }) => dataService.setEntitlement(plan, resource, payload),
    {
      onSuccess: () => {
        void queryClient.invalidateQueries([QueryKeys.billing]);
      },
    },
  );
};

/** Public pricing catalog: plan tiers and credit packs with INR prices. */
export const useBillingProducts = (
  config?: UseQueryOptions<TBillingProductsResponse>,
): ReturnType<typeof useQuery<TBillingProductsResponse>> =>
  useQuery<TBillingProductsResponse>(
    [QueryKeys.billingProducts],
    () => dataService.getBillingProducts(),
    {
      // Prices move only with a deploy; refetching on focus is noise.
      staleTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      ...config,
    },
  );

/** The caller's subscription tier and today's usage from `GET /api/billing/subscription`. */
export const useBillingSubscription = (
  config?: UseQueryOptions<TBillingSubscriptionResponse>,
): ReturnType<typeof useQuery<TBillingSubscriptionResponse>> =>
  useQuery<TBillingSubscriptionResponse>(
    [QueryKeys.billingSubscription],
    () => dataService.getBillingSubscription(),
    {
      // Tier changes only via checkout/webhook; a short staleness window is fine.
      staleTime: 60 * 1000,
      refetchOnWindowFocus: false,
      ...config,
    },
  );

/** Opens a Dodo hosted checkout (a mock redirect under DODO_MODE=mock) for the selection. */
export const useCreateCheckout = (): UseMutationResult<
  Awaited<ReturnType<typeof dataService.createCheckoutSession>>,
  unknown,
  TCheckoutRequest,
  unknown
> => useMutation((payload) => dataService.createCheckoutSession(payload));

/** Student verification state for the 50% Pro Student plan. */
export const useStudentStatus = (
  config?: UseQueryOptions<TStudentStatusResponse>,
): ReturnType<typeof useQuery<TStudentStatusResponse>> =>
  useQuery<TStudentStatusResponse>(
    [QueryKeys.billing, 'student'],
    () => dataService.getStudentStatus(),
    {
      staleTime: 30 * 1000,
      refetchOnWindowFocus: false,
      ...config,
    },
  );

/** Uploads the ID + college email and requests the OTP. */
export const useSubmitStudent = (): UseMutationResult<
  { id: string; pending: boolean },
  unknown,
  FormData,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((form) => dataService.submitStudentVerification(form), {
    onSuccess: () => {
      void queryClient.invalidateQueries([QueryKeys.billing, 'student']);
    },
  });
};

/** Confirms the OTP; the server approves immediately on success. */
export const useVerifyStudent = (): UseMutationResult<
  TStudentVerifyResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((code) => dataService.verifyStudentCode(code), {
    onSuccess: () => {
      void queryClient.invalidateQueries([QueryKeys.billing, 'student']);
      void queryClient.invalidateQueries([QueryKeys.billingSubscription]);
    },
  });
};

export const useResendStudentCode = (): UseMutationResult<
  { sent: boolean },
  unknown,
  void,
  unknown
> => useMutation(() => dataService.resendStudentCode());

/** Admin: recent student submissions. */
export const useStudentVerifications = (
  enabled: boolean,
  status?: string,
): ReturnType<typeof useQuery<{ items: TStudentVerificationRow[] }>> =>
  useQuery<{ items: TStudentVerificationRow[] }>(
    [QueryKeys.billing, 'student', 'admin', status ?? 'all'],
    () => dataService.listStudentVerifications(status),
    { enabled, staleTime: 15 * 1000, refetchOnWindowFocus: false },
  );

/** Admin: revoke a verification. */
export const useRevokeStudent = (): UseMutationResult<
  { revoked: boolean },
  unknown,
  { userId: string; note?: string },
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation(
    (payload) => dataService.revokeStudentVerification(payload.userId, payload.note),
    {
      onSuccess: () => {
        void queryClient.invalidateQueries([QueryKeys.billing, 'student']);
      },
    },
  );
};

/** Web Push availability and VAPID public key from `GET /api/push`. */
export const useGetPushConfig = (
  config?: UseQueryOptions<TPushConfigResponse>,
): ReturnType<typeof useQuery<TPushConfigResponse>> =>
  useQuery<TPushConfigResponse>([QueryKeys.pushConfig], () => dataService.getPushConfig(), {
    // The key changes only with a deploy; browsers re-subscribe on key rotation errors.
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
    ...config,
  });

/** Registers (or refreshes) this browser's push subscription on the server. */
export const useSubscribePush = (): UseMutationResult<
  { subscribed: boolean },
  unknown,
  TPushSubscribeRequest,
  unknown
> => useMutation((payload) => dataService.subscribePush(payload));

/** Removes this browser's push subscription row from the server. */
export const useUnsubscribePush = (): UseMutationResult<
  { deleted: boolean },
  unknown,
  { endpoint: string },
  unknown
> => useMutation((payload) => dataService.unsubscribePush(payload));
