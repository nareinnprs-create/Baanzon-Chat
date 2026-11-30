import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Mic,
  Plus,
  ShieldCheck,
  Sparkles,
  Telescope,
  Waves,
  Zap,
} from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useDocumentTitle, useLocalize } from '~/hooks';
import MarketingLayout from './MarketingLayout';

const LANGUAGES = [
  'हिन्दी',
  'বাংলা',
  'मराठी',
  'తెలుగు',
  'தமிழ்',
  'ગુજરાતી',
  'ಕನ್ನಡ',
  'മലയാളം',
  'ਪੰਜਾਬੀ',
  'ଓଡ଼ିଆ',
  'অসমীয়া',
  'اردو',
  'मैथिली',
  'ᱥᱟᱱᱛᱟᱲᱤ',
  'کٲشُر',
];

const CAPABILITIES: Array<{
  icon: typeof MessageSquare;
  title: TranslationKeys;
  body: TranslationKeys;
}> = [
  {
    icon: MessageSquare,
    title: 'com_marketing_cap_ask_title',
    body: 'com_marketing_cap_ask_body',
  },
  {
    icon: Camera,
    title: 'com_marketing_cap_vision_title',
    body: 'com_marketing_cap_vision_body',
  },
  {
    icon: ImageIcon,
    title: 'com_marketing_cap_image_title',
    body: 'com_marketing_cap_image_body',
  },
  {
    icon: Waves,
    title: 'com_marketing_cap_voice_title',
    body: 'com_marketing_cap_voice_body',
  },
  {
    icon: Telescope,
    title: 'com_marketing_cap_research_title',
    body: 'com_marketing_cap_research_body',
  },
  {
    icon: ShieldCheck,
    title: 'com_marketing_cap_privacy_title',
    body: 'com_marketing_cap_privacy_body',
  },
];

const WHY: Array<{ icon: typeof Zap; title: TranslationKeys; body: TranslationKeys }> = [
  {
    icon: Zap,
    title: 'com_marketing_why_speed_title',
    body: 'com_marketing_why_speed_body',
  },
  {
    icon: Mic,
    title: 'com_marketing_why_voice_title',
    body: 'com_marketing_why_voice_body',
  },
  {
    icon: Sparkles,
    title: 'com_marketing_why_tool_title',
    body: 'com_marketing_why_tool_body',
  },
];

const FAQ: Array<{ q: TranslationKeys; a: TranslationKeys }> = [
  { q: 'com_marketing_faq_q1', a: 'com_marketing_faq_a1' },
  { q: 'com_marketing_faq_q2', a: 'com_marketing_faq_a2' },
  { q: 'com_marketing_faq_q3', a: 'com_marketing_faq_a3' },
  { q: 'com_marketing_faq_q4', a: 'com_marketing_faq_a4' },
];

const PREVIEW_PLANS: Array<{
  name: string;
  price: string;
  note: TranslationKeys;
  body: TranslationKeys;
  featured?: boolean;
}> = [
  {
    name: 'Free',
    price: '₹0',
    note: 'com_marketing_forever',
    body: 'com_marketing_plan_free_body',
  },
  {
    name: 'Pro',
    price: '₹999',
    note: 'com_ui_pricing_per_month',
    body: 'com_marketing_plan_pro_body',
    featured: true,
  },
  {
    name: 'Pro Student',
    price: '₹499',
    note: 'com_ui_pricing_per_month',
    body: 'com_marketing_plan_student_body',
  },
];

export default function PublicLanding() {
  const t = useLocalize();
  useDocumentTitle(t('com_marketing_home_doc_title'));

  return (
    <MarketingLayout>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-40 h-[34rem] bg-[radial-gradient(60%_60%_at_50%_20%,rgb(var(--brand-celadon)/0.22),transparent_70%)]"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-border-light bg-surface-secondary px-3 py-1 text-xs font-medium text-text-secondary">
              <span className="size-1.5 rounded-full bg-brand-celadon" aria-hidden="true" />
              {t('com_marketing_eyebrow')}
            </span>
            <h1 className="font-display mt-6 text-5xl leading-[1.02] tracking-tight text-text-primary sm:text-6xl lg:text-7xl">
              {t('com_marketing_hero_title_1')}
              <br />
              {t('com_marketing_hero_title_2')}
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-text-secondary">
              {t('com_marketing_hero_sub')}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-full bg-surface-submit px-6 py-3 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
              >
                {t('com_marketing_start_free')}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                to="/plans"
                className="inline-flex items-center gap-2 rounded-full border border-border-medium px-6 py-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover"
              >
                {t('com_marketing_see_pricing')}
              </Link>
            </div>
            <p className="mt-5 text-xs text-text-secondary">{t('com_marketing_hero_trust')}</p>
          </div>

          {/* Product preview */}
          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-[2.5rem] bg-[radial-gradient(70%_70%_at_60%_30%,rgb(var(--brand-celadon)/0.18),transparent_70%)]"
            />
            <div className="relative rounded-[1.75rem] border border-border-light bg-surface-secondary p-4 shadow-[var(--shadow-card)] sm:p-5">
              <div className="flex items-center justify-between border-b border-border-light pb-3">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-full bg-brand-celadon/20">
                    <span className="size-2 rounded-full bg-brand-celadon" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium">{t('com_marketing_diya')}</span>
                </div>
                <span className="rounded-full border border-border-light px-2 py-0.5 text-[11px] text-text-secondary">
                  {t('com_marketing_demo_badge')}
                </span>
              </div>
              <div className="space-y-3 pt-4 text-sm leading-6">
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-surface-submit px-4 py-2.5 text-text-inverted">
                  {t('com_marketing_demo_question')}
                </p>
                <p className="w-fit max-w-[90%] rounded-2xl rounded-bl-md border border-border-light bg-surface-primary px-4 py-2.5">
                  {t('com_marketing_demo_answer')}
                </p>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-text-secondary">
                  <span className="rounded-full border border-border-light px-2 py-1">
                    {t('com_marketing_demo_image_read')}
                  </span>
                  <span className="rounded-full border border-border-light px-2 py-1">
                    {t('com_marketing_demo_read_aloud')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Languages */}
      <section className="border-y border-border-light bg-surface-primary-alt">
        <div className="mx-auto max-w-6xl px-5 py-8">
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
            <Languages className="size-4" aria-hidden="true" />
            {t('com_marketing_languages_label')}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {LANGUAGES.map((language) => (
              <span
                key={language}
                className="rounded-full border border-border-light bg-surface-primary px-3 py-1.5 text-sm text-text-primary"
              >
                {language}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Lucky draw */}
      <section className="border-b border-border-light bg-surface-primary">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
              {t('com_lucky_public_eyebrow')}
            </p>
            <p className="font-display mt-1 text-2xl tracking-tight text-text-primary">
              {t('com_lucky_public_title')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/lucky-draw-rules"
              className="text-sm text-text-secondary hover:text-text-primary"
            >
              {t('com_lucky_rules_title')}
            </Link>
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-full bg-surface-submit px-5 py-2.5 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
            >
              {t('com_lucky_public_cta')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
            {t('com_marketing_cap_eyebrow')}
          </p>
          <h2 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
            {t('com_marketing_cap_title')}
          </h2>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="rounded-2xl border border-border-light bg-surface-secondary p-6 transition-colors hover:border-border-medium"
            >
              <Icon className="size-5 text-text-secondary" aria-hidden="true" />
              <h3 className="mt-4 text-base font-medium">{t(title)}</h3>
              <p className="mt-2 text-sm leading-6 text-text-secondary">{t(body)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Why it feels different */}
      <section className="border-y border-border-light bg-surface-primary-alt">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-3">
          {WHY.map(({ icon: Icon, title, body }) => (
            <div key={title}>
              <Icon className="size-5 text-brand-celadon" aria-hidden="true" />
              <h3 className="mt-4 text-lg font-medium">{t(title)}</h3>
              <p className="mt-2 text-sm leading-6 text-text-secondary">{t(body)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing preview */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
              {t('com_marketing_simple_pricing')}
            </p>
            <h2 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
              {t('com_marketing_pricing_preview_title')}
            </h2>
          </div>
          <Link
            to="/plans"
            className="inline-flex items-center gap-1 text-sm font-medium text-accent-primary hover:underline"
          >
            {t('com_marketing_compare_plans')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {PREVIEW_PLANS.map((plan) => (
            <div
              key={plan.name}
              className={
                plan.featured
                  ? 'rounded-2xl border border-accent-primary bg-surface-primary p-6 shadow-[var(--shadow-card)]'
                  : 'rounded-2xl border border-border-light bg-surface-secondary p-6'
              }
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-medium">{plan.name}</h3>
                {plan.featured && (
                  <span className="rounded-full bg-accent-primary/10 px-2 py-0.5 text-[11px] font-medium text-accent-primary">
                    {t('com_marketing_most_popular')}
                  </span>
                )}
              </div>
              <p className="mt-4 text-3xl tracking-tight">
                {plan.price}
                <span className="ml-1 text-sm font-normal text-text-secondary">{t(plan.note)}</span>
              </p>
              <p className="mt-3 text-sm leading-6 text-text-secondary">{t(plan.body)}</p>
              <Link
                to={plan.name === 'Free' ? '/register' : '/plans'}
                className="mt-6 inline-flex w-full items-center justify-center rounded-full border border-border-medium px-4 py-2.5 text-sm font-medium transition-colors hover:bg-surface-hover"
              >
                {plan.name === 'Free'
                  ? t('com_marketing_start_free')
                  : t('com_marketing_choose_plan')}
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-border-light bg-surface-primary-alt">
        <div className="mx-auto max-w-3xl px-5 py-20">
          <h2 className="font-display text-4xl tracking-tight">{t('com_marketing_faq_title')}</h2>
          <div className="mt-8 divide-y divide-border-light">
            {FAQ.map((item) => (
              <details key={item.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium">
                  {t(item.q)}
                  <Plus
                    className="size-4 shrink-0 text-text-secondary transition-transform group-open:rotate-45"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-3 text-sm leading-6 text-text-secondary">{t(item.a)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="rounded-[2rem] border border-border-light bg-surface-secondary px-6 py-12 text-center sm:px-12">
          <h2 className="font-display text-4xl tracking-tight sm:text-5xl">
            {t('com_marketing_cta_title')}
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-text-secondary">
            {t('com_marketing_cta_body')}
          </p>
          <Link
            to="/register"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-surface-submit px-6 py-3 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
          >
            {t('com_marketing_start_free')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
