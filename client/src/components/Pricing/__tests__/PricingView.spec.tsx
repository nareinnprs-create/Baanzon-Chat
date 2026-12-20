import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TBillingProductsResponse } from 'librechat-data-provider';
import { PricingView } from '../index';

jest.mock('~/utils/fullPageRedirect', () => ({ redirectTo: jest.fn() }));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useDocumentTitle: jest.fn(),
}));

jest.mock('~/data-provider/Usage/Usage', () => ({
  useUsageMetersQuery: jest.fn(),
}));

jest.mock('~/data-provider', () => {
  const checkoutApi = { mutate: jest.fn(), isPending: false };
  return {
    useBillingProducts: jest.fn(),
    useBillingSubscription: jest.fn(),
    useStudentStatus: () => ({ data: { status: 'none' }, isLoading: false }),
    useSubmitStudent: () => ({ mutate: jest.fn(), isPending: false }),
    useVerifyStudent: () => ({ mutate: jest.fn(), isPending: false }),
    useResendStudentCode: () => ({ mutate: jest.fn(), isPending: false }),
    useBillingPlayProducts: () => ({ data: undefined, isLoading: false }),
    useVerifyBillingPlayPurchase: () => ({ mutate: jest.fn(), isPending: false }),
    useCreateCheckout: () => checkoutApi,
  };
});

const { useBillingProducts, useBillingSubscription, useCreateCheckout } = jest.requireMock(
  '~/data-provider',
) as {
  useBillingProducts: jest.Mock;
  useBillingSubscription: jest.Mock;
  useCreateCheckout: () => { mutate: jest.Mock; isPending: boolean };
};
let checkoutApi: { mutate: jest.Mock; isPending: boolean };
const { useUsageMetersQuery } = jest.requireMock('~/data-provider/Usage/Usage') as {
  useUsageMetersQuery: jest.Mock;
};

const catalog: TBillingProductsResponse = {
  products: [
    { product: 'lite', tier: 'lite', label: 'Lite', inrMonthly: 499, inrYearly: 4990 },
    { product: 'pro', tier: 'pro', label: 'Pro', inrMonthly: 999, inrYearly: null },
    {
      product: 'pro_student',
      tier: 'pro',
      label: 'Pro Student',
      inrMonthly: 499,
      inrYearly: 4990,
      student: true,
    },
  ],
  packs: [{ pack: 'lite_pack', label: 'Lite pack', inr: 99, credits: 200 }],
};

const renderView = () =>
  render(
    <MemoryRouter initialEntries={['/pricing']}>
      <QueryClientProvider client={new QueryClient()}>
        <PricingView />
      </QueryClientProvider>
    </MemoryRouter>,
  );

describe('PricingView', () => {
  beforeEach(() => {
    localStorage.removeItem('baanzon_android_app');
    checkoutApi = useCreateCheckout() as { mutate: jest.Mock; isPending: boolean };
    checkoutApi.mutate.mockReset();
    checkoutApi.mutate.mockImplementation(
      (_payload: unknown, options?: { onSuccess?: (d: unknown) => void }) => {
        options?.onSuccess?.({ url: 'https://checkout.example.com/session' });
      },
    );
    useBillingProducts.mockReturnValue({ data: catalog, isLoading: false });
    useBillingSubscription.mockReturnValue({ data: undefined });
    useUsageMetersQuery.mockReturnValue({ data: undefined });
  });

  it('renders the catalog tiers and credit packs with their INR prices', () => {
    renderView();

    expect(screen.getByText('Lite')).toBeInTheDocument();
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.getByText('Lite pack')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'com_ui_pricing_subscribe' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'com_ui_pricing_topup' })).toBeInTheDocument();
    expect(screen.getByText('200 com_ui_pricing_credits')).toBeInTheDocument();
  });

  it('marks the caller\u2019s current tier from the subscription summary', () => {
    useBillingSubscription.mockReturnValue({
      data: { tier: 'lite', status: 'active', product: 'lite' },
    });
    renderView();

    const badges = screen.getAllByText('com_ui_pricing_current_plan');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('section')?.textContent).toContain('Lite');
  });

  it('marks only the purchased product as current, not every product on the tier', () => {
    useBillingSubscription.mockReturnValue({
      data: { tier: 'pro', status: 'active', product: 'pro' },
    });
    renderView();

    const badges = screen.getAllByText('com_ui_pricing_current_plan');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('section')?.textContent).not.toContain('Pro Student');
  });

  it('shows no current-plan badge without a subscription summary', () => {
    renderView();

    expect(screen.queryByText('com_ui_pricing_current_plan')).not.toBeInTheDocument();
  });

  it('buys a pack through checkout with the pack payload', async () => {
    renderView();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_pricing_topup' }));

    await waitFor(() =>
      expect(checkoutApi.mutate).toHaveBeenCalledWith({ pack: 'lite_pack' }, expect.anything()),
    );
  });

  it('subscribes to a tier under the selected billing cycle', () => {
    renderView();

    fireEvent.click(screen.getByRole('radio', { name: 'com_ui_pricing_yearly' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_pricing_subscribe' })[0]);

    expect(checkoutApi.mutate).toHaveBeenCalledWith(
      { tier: 'lite', cycle: 'yearly' },
      expect.anything(),
    );
  });

  it('renders no web purchase surface inside the Android app', () => {
    localStorage.setItem('baanzon_android_app', '1');
    renderView();

    /* The TWA branch returns PlayBilling before the web catalog, so the web
     * subscribe/top-up buttons and the checkout mutation must be absent. */
    expect(
      screen.queryByRole('button', { name: 'com_ui_pricing_subscribe' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'com_ui_pricing_topup' })).not.toBeInTheDocument();
    expect(checkoutApi.mutate).not.toHaveBeenCalled();
  });

  it('shows today\u2019s usage and prompts once a cap reaches 80%', () => {
    useUsageMetersQuery.mockReturnValue({
      data: {
        plan: 'free',
        day: '2026-12-06',
        meters: [
          { resource: 'messages', used: 40, limit: null, unit: 'messages' },
          { resource: 'images', used: 4, limit: 5, unit: 'images' },
          { resource: 'voice', used: 2, limit: 10, unit: 'min' },
        ],
      },
    });
    renderView();

    expect(screen.getByText('com_ui_pricing_usage_title')).toBeInTheDocument();
    expect(screen.getByText('4 of 5 images')).toBeInTheDocument();
    expect(screen.getByText('40 messages')).toBeInTheDocument();
    expect(screen.getByText('com_ui_pricing_usage_upgrade')).toBeInTheDocument();
  });

  it('does not prompt while every cap still has headroom', () => {
    useUsageMetersQuery.mockReturnValue({
      data: {
        plan: 'pro',
        day: '2026-12-06',
        meters: [
          { resource: 'messages', used: 5, limit: null, unit: 'messages' },
          { resource: 'images', used: 1, limit: 75, unit: 'images' },
        ],
      },
    });
    renderView();

    expect(screen.getByText('1 of 75 images')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_pricing_usage_upgrade')).not.toBeInTheDocument();
  });

  it('shows the yearly per-month equivalent and savings hint', () => {
    renderView();

    expect(screen.getByText('com_marketing_save_yearly')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'com_ui_pricing_yearly' }));

    expect(screen.getAllByText('com_marketing_billed_yearly')).toHaveLength(2);
  });

  it('opens student verification from the student plan CTA', () => {
    renderView();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_student_verify_cta' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('com_ui_student_verify_title')).toBeInTheDocument();
  });

  it('shows a catalog error with retry when products fail to load', () => {
    const refetch = jest.fn();
    useBillingProducts.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });
    renderView();

    expect(screen.getByText('com_ui_pricing_catalog_error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('surfaces a checkout failure without leaving the page', () => {
    checkoutApi.mutate.mockImplementation(
      (_payload: unknown, options?: { onError?: () => void }) => {
        options?.onError?.();
      },
    );
    renderView();

    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_pricing_subscribe' })[0]);

    expect(screen.getByText('com_ui_checkout_error')).toBeInTheDocument();
  });

  it('shows the plan name alongside usage when the meter payload includes it', () => {
    useUsageMetersQuery.mockReturnValue({
      data: {
        plan: 'pro',
        day: '2026-12-06',
        meters: [{ resource: 'images', used: 1, limit: 75, unit: 'images' }],
      },
    });
    renderView();

    expect(screen.getByText('com_nav_plan: pro')).toBeInTheDocument();
  });
});
