import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button, UsageMeter } from '@librechat/client';
import { AlertCircle, Check, GraduationCap, Sparkles } from 'lucide-react';
import type { TCheckoutRequest, TPlanProduct, TPackProduct } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useBillingProducts,
  useBillingSubscription,
  useCreateCheckout,
  useStudentStatus,
} from '~/data-provider';
import WorkspaceShell from '~/components/Workspace/WorkspaceShell';
import { useUsageMetersQuery } from '~/data-provider/Usage/Usage';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { redirectTo } from '~/utils/fullPageRedirect';
import SubscriptionManage from './SubscriptionManage';
import { isAndroidApp } from '~/utils/androidApp';
import Skeleton from '~/components/ui/Skeleton';
import StudentVerify from './StudentVerify';
import PlayBilling from './PlayBilling';
import { cn } from '~/utils';

type Cycle = 'monthly' | 'yearly';

const formatInr = (value: number) => `₹${new Intl.NumberFormat().format(value)}`;

function Card({
  children,
  className,
  featured = false,
}: {
  children: React.ReactNode;
  className?: string;
  featured?: boolean;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-2xl border bg-surface-primary p-5 sm:p-6',
        featured
          ? 'border-accent-primary shadow-sm ring-1 ring-accent-primary'
          : 'border-border-light',
        className,
      )}
    >
      {children}
    </section>
  );
}

function CycleToggle({ cycle, setCycle }: { cycle: Cycle; setCycle: (cycle: Cycle) => void }) {
  const localize = useLocalize();
  const options: { value: Cycle; labelKey: TranslationKeys }[] = [
    { value: 'monthly', labelKey: 'com_ui_pricing_monthly' },
    { value: 'yearly', labelKey: 'com_ui_pricing_yearly' },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={localize('com_ui_pricing_cycle')}
      className="inline-flex rounded-lg border border-border-light bg-surface-secondary p-0.5"
    >
      {options.map((option) => {
        const selected = cycle === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setCycle(option.value)}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              selected
                ? 'bg-surface-primary text-text-primary shadow-sm'
                : 'text-text-secondary hover:text-text-primary',
            )}
          >
            {localize(option.labelKey)}
          </button>
        );
      })}
    </div>
  );
}

function ProductCard({
  product,
  cycle,
  onBuy,
  onVerify,
  studentVerified,
  onRegularPro,
  busy,
  current,
}: {
  product: TPlanProduct;
  cycle: Cycle;
  onBuy: (payload: TCheckoutRequest) => void;
  onVerify: () => void;
  studentVerified: boolean;
  onRegularPro: boolean;
  busy: boolean;
  current: boolean;
}) {
  const localize = useLocalize();
  const yearlyPrice = product.inrYearly;
  const yearly = yearlyPrice != null;
  const price = cycle === 'yearly' && yearly ? yearlyPrice : product.inrMonthly;
  const needsVerification = product.student === true && !studentVerified;
  const featured = product.product === 'pro';
  const features = [1, 2, 3, 4].map((index) =>
    localize(`com_ui_pricing_feature_${product.product}_${index}` as TranslationKeys),
  );
  let actionLabel = localize('com_ui_pricing_subscribe');
  if (busy) {
    actionLabel = localize('com_ui_pricing_redirecting');
  } else if (needsVerification) {
    actionLabel = localize('com_ui_student_verify_cta');
  }
  return (
    <Card className="h-full" featured={featured}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-text-primary">{product.label}</h3>
        {featured && (
          <span className="rounded-full bg-accent-primary px-2 py-0.5 text-xs font-medium text-text-inverted">
            {localize('com_ui_pricing_popular')}
          </span>
        )}
        {product.student && (
          <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-xs font-medium text-text-primary">
            {localize('com_ui_student_badge')}
          </span>
        )}
        {current && (
          <span className="rounded-full border border-status-success-border bg-status-success-subtle px-2 py-0.5 text-xs font-medium text-status-success">
            {localize('com_ui_pricing_current_plan')}
          </span>
        )}
      </div>
      <div>
        <p className="flex items-baseline gap-1 text-text-primary">
          <span className="text-3xl font-semibold tabular-nums tracking-tight">
            {formatInr(price)}
          </span>
          <span className="text-sm text-text-secondary">
            {cycle === 'yearly' && yearly
              ? localize('com_ui_pricing_per_year')
              : localize('com_ui_pricing_per_month')}
          </span>
        </p>
        {yearly && cycle === 'yearly' && yearlyPrice != null && (
          <p className="mt-0.5 text-xs text-text-secondary">
            {localize('com_marketing_billed_yearly', {
              0: formatInr(Math.round(yearlyPrice / 12)),
            })}
          </p>
        )}
        {!yearly && cycle === 'yearly' && (
          <p className="mt-0.5 text-xs text-text-secondary">
            {localize('com_ui_pricing_monthly_only')}
          </p>
        )}
      </div>
      {product.student && studentVerified && onRegularPro && !current && (
        <p className="rounded-lg border border-border-light bg-surface-secondary p-2 text-xs text-text-secondary">
          {localize('com_ui_student_switch_hint')}
        </p>
      )}
      <ul className="mt-1 flex-1 space-y-2 text-sm text-text-secondary">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-status-success" aria-hidden="true" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <Button
        variant={featured ? 'submit' : 'secondary'}
        onClick={() => (needsVerification ? onVerify() : onBuy({ tier: product.product, cycle }))}
        disabled={busy}
        className="mt-auto w-full"
      >
        {actionLabel}
      </Button>
    </Card>
  );
}

function PackCard({
  pack,
  onBuy,
  busy,
}: {
  pack: TPackProduct;
  onBuy: (payload: TCheckoutRequest) => void;
  busy: boolean;
}) {
  const localize = useLocalize();
  return (
    <Card className="h-full">
      <h3 className="flex items-center gap-2 text-base font-semibold text-text-primary">
        <Sparkles className="icon-md text-accent-primary" aria-hidden="true" />
        {pack.label}
      </h3>
      <div>
        <p className="text-2xl font-semibold tabular-nums tracking-tight text-text-primary">
          {formatInr(pack.inr)}
        </p>
        <p className="mt-0.5 text-sm text-text-secondary">
          {`${new Intl.NumberFormat().format(pack.credits)} ${localize('com_ui_pricing_credits')}`}
        </p>
      </div>
      <Button
        variant="outline"
        onClick={() => onBuy({ pack: pack.pack })}
        disabled={busy}
        className="mt-auto w-full"
      >
        {busy ? localize('com_ui_pricing_redirecting') : localize('com_ui_pricing_topup')}
      </Button>
    </Card>
  );
}

/** Today's metered usage, read from the same counters the routes enforce. A
 *  meter that is at 80% of its cap is where an upgrade prompt earns its space. */
function UsageCard() {
  const localize = useLocalize();
  const { data, isLoading } = useUsageMetersQuery();
  const meters = data?.meters ?? [];
  if (meters.length === 0) {
    if (isLoading === true) {
      return (
        <div
          className="rounded-2xl border border-border-light bg-surface-primary p-4"
          aria-busy="true"
          aria-label={localize('com_ui_pricing_loading')}
        >
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-3 h-3 w-full" />
          <Skeleton className="mt-3 h-3 w-2/3" />
        </div>
      );
    }
    return null;
  }
  const labelKeys: Record<string, TranslationKeys> = {
    messages: 'com_ui_pricing_usage_messages',
    images: 'com_ui_pricing_usage_images',
    voice: 'com_ui_pricing_usage_voice',
  };
  const nearCap = meters.some(
    (meter) => meter.limit != null && meter.limit > 0 && meter.used / meter.limit >= 0.8,
  );
  return (
    <Card className="mt-4 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-primary">
          {localize('com_ui_pricing_usage_title')}
        </h2>
        {data?.plan != null && data.plan !== '' && (
          <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-xs font-medium text-text-secondary">
            {`${localize('com_nav_plan')}: ${data.plan}`}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {meters.map((meter) => (
          <UsageMeter
            key={meter.resource}
            label={localize(labelKeys[meter.resource] ?? 'com_ui_pricing_usage_title')}
            used={meter.used}
            limit={meter.limit}
            unit={meter.unit}
          />
        ))}
      </div>
      {nearCap && (
        <Alert variant="warning" role="status" className="text-xs">
          {localize('com_ui_pricing_usage_upgrade')}
        </Alert>
      )}
    </Card>
  );
}

/** The purchase surface the backend billing routes already serve: the public
 *  catalog from `GET /api/billing/products`, and Dodo hosted checkout opened by
 *  `POST /api/billing/checkout` for one plan subscription or one credit pack. */
export function PricingView() {
  const localize = useLocalize();
  useDocumentTitle(localize('com_nav_pricing'));
  const [searchParams] = useSearchParams();
  const mockPack = searchParams.get('mock_checkout');
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [error, setError] = useState('');
  const productsQuery = useBillingProducts();
  const subscription = useBillingSubscription();
  const studentQuery = useStudentStatus();
  const checkout = useCreateCheckout();
  const [studentOpen, setStudentOpen] = useState(false);
  /** The Play app (TWA) never renders a purchase surface: the catalog below is
   *  gated off entirely, so no in-app digital purchase can start. */
  const inTwa = isAndroidApp();

  const buy = (payload: TCheckoutRequest) => {
    setError('');
    checkout.mutate(payload, {
      onSuccess: (data) => redirectTo(data.url),
      onError: () => setError(localize('com_ui_checkout_error')),
    });
  };

  if (inTwa) {
    return (
      <WorkspaceShell
        title={localize('com_ui_pricing_title')}
        icon={<Sparkles className="size-4" aria-hidden="true" />}
        className="mx-auto h-full w-full max-w-5xl"
        contentClassName="px-4 pb-28 pt-4 sm:px-6"
      >
        <UsageCard />
        <PlayBilling />
      </WorkspaceShell>
    );
  }

  const busy = checkout.isPending;
  const endedPlan =
    subscription.data?.status === 'canceled' || subscription.data?.status === 'expired';
  const products = productsQuery.data?.products ?? [];
  const packs = productsQuery.data?.packs ?? [];
  const hasYearly = products.some((product) => product.inrYearly != null);

  let catalogContent: React.ReactNode;
  if (productsQuery.isLoading) {
    catalogContent = (
      <div
        className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        aria-busy="true"
        aria-label={localize('com_ui_pricing_loading')}
      >
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="rounded-2xl border border-border-light bg-surface-primary p-5"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-4 h-8 w-32" />
            <Skeleton className="mt-5 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-5/6" />
            <Skeleton className="mt-4 h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
    );
  } else if (productsQuery.isError === true) {
    catalogContent = (
      <Alert variant="error" className="mt-6">
        <div className="flex flex-col items-start gap-2">
          <span>
            {localize('com_ui_pricing_catalog_error' as TranslationKeys, {
              defaultValue: "We couldn't load the pricing catalog.",
            })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void productsQuery.refetch?.()}
          >
            {localize('com_ui_retry')}
          </Button>
        </div>
      </Alert>
    );
  } else {
    catalogContent = (
      <>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-text-secondary">
              {localize('com_ui_pricing_plans')}
            </h2>
            {hasYearly && (
              <span className="hidden text-xs font-medium text-status-success sm:inline">
                {localize('com_marketing_save_yearly')}
              </span>
            )}
          </div>
          {hasYearly && <CycleToggle cycle={cycle} setCycle={setCycle} />}
        </div>
        {products.length === 0 ? (
          <Alert variant="neutral" className="mt-3 text-sm">
            {localize('com_ui_pricing_catalog_empty' as TranslationKeys, {
              defaultValue: 'No plans are available right now.',
            })}
          </Alert>
        ) : (
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.product}
                product={product}
                cycle={cycle}
                onBuy={buy}
                onVerify={() => setStudentOpen(true)}
                studentVerified={studentQuery.data?.status === 'verified'}
                onRegularPro={subscription.data?.product === 'pro'}
                busy={busy}
                current={product.product === subscription.data?.product}
              />
            ))}
          </div>
        )}

        {products.some((product) => product.student) && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-secondary">
            <GraduationCap className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {studentQuery.data?.status === 'verified'
                ? localize('com_ui_student_verified_hint')
                : localize('com_ui_student_promo')}
            </span>
          </div>
        )}

        <StudentVerify open={studentOpen} onOpenChange={setStudentOpen} />

        <SubscriptionManage />

        {packs.length > 0 && (
          <>
            <h2 className="mt-8 text-sm font-semibold text-text-secondary">
              {localize('com_ui_pricing_packs')}
            </h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {packs.map((pack) => (
                <PackCard key={pack.pack} pack={pack} onBuy={buy} busy={busy} />
              ))}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <WorkspaceShell
      title={localize('com_ui_pricing_title')}
      description={localize('com_ui_pricing_subtitle')}
      icon={<Sparkles className="size-4" aria-hidden="true" />}
      className="mx-auto h-full w-full max-w-5xl"
      contentClassName="px-4 pb-28 pt-4 sm:px-6"
    >
      <UsageCard />

      {mockPack != null && (
        <Alert variant="neutral" icon={<AlertCircle className="size-4" />} className="mt-3 text-sm">
          {localize('com_ui_pricing_mock_note')}
        </Alert>
      )}

      {error != null && error !== '' && (
        <Alert variant="error" className="mt-3 text-sm">
          {error}
        </Alert>
      )}

      {endedPlan && (
        <Alert variant="warning" className="mt-3 text-sm">
          {localize('com_ui_billing_ended_hint')}
        </Alert>
      )}

      {catalogContent}
    </WorkspaceShell>
  );
}

export default PricingView;
