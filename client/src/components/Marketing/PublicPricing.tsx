import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TranslationKeys } from '~/hooks';
import { useDocumentTitle, useLocalize } from '~/hooks';
import MarketingLayout from './MarketingLayout';

type Plan = {
  product: string;
  tier: string;
  label: string;
  inrMonthly: number;
  inrYearly: number | null;
  student: boolean;
};

type Pack = { pack: string; label: string; inr: number; credits: number };

/** Rendered before (and if) the public catalog responds, so the page never
 *  flashes an empty state. Values mirror api/server/services/billing/catalog.js. */
const FALLBACK_PLANS: Plan[] = [
  { product: 'free', tier: 'free', label: 'Free', inrMonthly: 0, inrYearly: null, student: false },
  {
    product: 'lite',
    tier: 'lite',
    label: 'Lite',
    inrMonthly: 299,
    inrYearly: 2990,
    student: false,
  },
  { product: 'pro', tier: 'pro', label: 'Pro', inrMonthly: 999, inrYearly: 9990, student: false },
  {
    product: 'pro_student',
    tier: 'pro',
    label: 'Pro Student',
    inrMonthly: 499,
    inrYearly: 4990,
    student: true,
  },
  {
    product: 'enterprise',
    tier: 'enterprise',
    label: 'Enterprise',
    inrMonthly: 9999,
    inrYearly: null,
    student: false,
  },
];

const FALLBACK_PACKS: Pack[] = [
  { pack: 'lite_pack', label: 'Lite pack', inr: 99, credits: 200 },
  { pack: 'pro_pack', label: 'Pro pack', inr: 199, credits: 500 },
];

const FEATURE_KEYS: Record<string, TranslationKeys[]> = {
  free: [
    'com_marketing_feature_free_1',
    'com_marketing_feature_free_2',
    'com_marketing_feature_free_3',
    'com_marketing_feature_free_4',
  ],
  lite: [
    'com_marketing_feature_lite_1',
    'com_marketing_feature_lite_2',
    'com_marketing_feature_lite_3',
    'com_marketing_feature_lite_4',
  ],
  pro: [
    'com_marketing_feature_pro_1',
    'com_marketing_feature_pro_2',
    'com_marketing_feature_pro_3',
    'com_marketing_feature_pro_4',
  ],
  pro_student: [
    'com_marketing_feature_student_1',
    'com_marketing_feature_student_2',
    'com_marketing_feature_student_3',
    'com_marketing_feature_student_4',
  ],
  enterprise: [
    'com_marketing_feature_enterprise_1',
    'com_marketing_feature_enterprise_2',
    'com_marketing_feature_enterprise_3',
    'com_marketing_feature_enterprise_4',
  ],
};

const rupees = (value: number) => `₹${new Intl.NumberFormat('en-IN').format(value)}`;

export default function PublicPricing() {
  const t = useLocalize();
  useDocumentTitle(t('com_marketing_pricing_doc_title'));
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [plans, setPlans] = useState<Plan[]>(FALLBACK_PLANS);
  const [packs, setPacks] = useState<Pack[]>(FALLBACK_PACKS);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/billing/products')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { products?: Plan[]; packs?: Pack[] } | null) => {
        if (cancelled || !data?.products?.length) {
          return;
        }
        const free: Plan = {
          product: 'free',
          tier: 'free',
          label: 'Free',
          inrMonthly: 0,
          inrYearly: null,
          student: false,
        };
        setPlans([free, ...data.products]);
        if (data.packs?.length) {
          setPacks(data.packs);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const ordered = useMemo(() => {
    const rank: Record<string, number> = {
      free: 0,
      lite: 1,
      pro: 2,
      pro_student: 3,
      enterprise: 4,
    };
    return [...plans].sort((a, b) => (rank[a.product] ?? 9) - (rank[b.product] ?? 9));
  }, [plans]);

  const periodLabel = (plan: Plan): string => {
    if (plan.inrMonthly === 0) {
      return t('com_marketing_forever');
    }
    if (cycle === 'yearly' && plan.inrYearly != null) {
      return t('com_ui_pricing_per_year');
    }
    return t('com_ui_pricing_per_month');
  };

  const ctaLabel = (plan: Plan): string => {
    if (plan.inrMonthly === 0) {
      return t('com_marketing_start_free');
    }
    if (plan.student) {
      return t('com_marketing_verify_subscribe');
    }
    return t('com_marketing_choose_plan');
  };

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
            {t('com_marketing_pricing')}
          </p>
          <h1 className="font-display mt-3 text-5xl tracking-tight sm:text-6xl">
            {t('com_marketing_pricing_title_1')}
            <br />
            {t('com_marketing_pricing_title_2')}
          </h1>
          <p className="mt-5 text-lg leading-8 text-text-secondary">
            {t('com_marketing_pricing_sub')}
          </p>
        </div>

        <div className="mt-8 flex items-center gap-2">
          <div
            role="radiogroup"
            aria-label={t('com_ui_pricing_cycle')}
            onKeyDown={(event) => {
              let next: 'monthly' | 'yearly' | null = null;
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'End') {
                next = 'yearly';
              } else if (
                event.key === 'ArrowLeft' ||
                event.key === 'ArrowUp' ||
                event.key === 'Home'
              ) {
                next = 'monthly';
              }
              if (next == null) {
                return;
              }
              event.preventDefault();
              setCycle(next);
              const radios =
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
              radios[next === 'yearly' ? 1 : 0]?.focus();
            }}
            className="inline-flex rounded-full border border-border-light bg-surface-secondary p-1"
          >
            {(['monthly', 'yearly'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={cycle === value}
                onClick={() => setCycle(value)}
                className={
                  cycle === value
                    ? 'inline-flex min-h-11 items-center justify-center rounded-full bg-surface-primary px-4 text-sm font-medium shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary'
                    : 'inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary'
                }
              >
                {value === 'monthly' ? t('com_ui_pricing_monthly') : t('com_ui_pricing_yearly')}
              </button>
            ))}
          </div>
          <span className="text-xs text-text-secondary">{t('com_marketing_save_yearly')}</span>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ordered.map((plan) => {
            const featured = plan.product === 'pro';
            const price =
              cycle === 'yearly' && plan.inrYearly != null ? plan.inrYearly : plan.inrMonthly;
            const features = (FEATURE_KEYS[plan.product] ?? []).map((key) => t(key));
            return (
              <div
                key={plan.product}
                className={
                  featured
                    ? 'relative flex flex-col rounded-2xl border border-accent-primary bg-surface-primary p-6 shadow-[var(--shadow-card)]'
                    : 'flex flex-col rounded-2xl border border-border-light bg-surface-secondary p-6'
                }
              >
                {featured && (
                  <span className="absolute -top-3 left-6 rounded-full bg-accent-primary px-2.5 py-0.5 text-[11px] font-medium text-text-inverted">
                    {t('com_marketing_most_popular')}
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-medium">{plan.label}</h2>
                  {plan.student && (
                    <span className="rounded-full border border-border-medium px-2 py-0.5 text-[11px] text-text-secondary">
                      {t('com_marketing_student')}
                    </span>
                  )}
                </div>
                <p className="mt-4 text-4xl tracking-tight">
                  {rupees(price)}
                  <span className="ml-1 text-sm font-normal text-text-secondary">
                    {periodLabel(plan)}
                  </span>
                </p>
                {cycle === 'yearly' && plan.inrYearly != null && (
                  <p className="mt-1 text-xs text-text-secondary">
                    {t('com_marketing_billed_yearly', {
                      0: rupees(plan.inrMonthly),
                    })}
                  </p>
                )}
                <ul className="mt-5 space-y-2 text-sm text-text-secondary">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 size-4 shrink-0 text-status-success"
                        aria-hidden="true"
                      />
                      {feature}
                    </li>
                  ))}
                </ul>
                <Link
                  to={plan.inrMonthly === 0 ? '/register' : '/register?redirect_to=%2Fpricing'}
                  className={
                    featured
                      ? 'mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-accent-primary px-4 py-2.5 text-sm font-medium text-text-inverted transition-colors hover:bg-accent-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary'
                      : 'mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-border-medium px-4 py-2.5 text-sm font-medium transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary'
                  }
                >
                  {ctaLabel(plan)}
                </Link>
              </div>
            );
          })}
        </div>

        <div className="mt-12 rounded-2xl border border-border-light bg-surface-secondary p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-medium">{t('com_marketing_credit_packs')}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {t('com_marketing_credit_packs_hint')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {packs.map((pack) => (
                <Link
                  key={pack.pack}
                  to="/register?redirect_to=%2Fpricing"
                  className="inline-flex min-h-11 items-center rounded-full border border-border-medium px-4 py-2 text-sm hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  {t('com_marketing_pack_line', {
                    0: pack.label,
                    1: rupees(pack.inr),
                    2: String(pack.credits),
                  })}
                </Link>
              ))}
            </div>
          </div>
        </div>

        <p className="mt-8 text-xs leading-5 text-text-secondary">
          {t('com_marketing_pricing_note')}
        </p>
      </section>
    </MarketingLayout>
  );
}
