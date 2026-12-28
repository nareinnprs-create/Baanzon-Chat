import { Link } from 'react-router-dom';
import { BookOpen, CircleHelp, LifeBuoy, MessageSquare, ShieldCheck } from 'lucide-react';
import { useDocumentTitle, useLocalize } from '~/hooks';
import MarketingLayout from './MarketingLayout';
import { localizeMarketing as copy } from './copy';

const TOPICS = [
  {
    icon: MessageSquare,
    title: 'Getting started',
    body: 'Start a chat, pick a model or agent, and attach files or photos to your message.',
    href: '/welcome#capabilities',
    cta: 'Explore capabilities',
  },
  {
    icon: BookOpen,
    title: 'Account and billing',
    body: 'Plans, credit packs, student verification and invoices are managed from your account.',
    href: '/plans',
    cta: 'Compare plans',
  },
  {
    icon: ShieldCheck,
    title: 'Privacy and security',
    body: 'Review how conversations are stored, exported and deleted, and what enterprise controls exist.',
    href: '/welcome#faq',
    cta: 'Read the FAQ',
  },
];

const RESOURCES = [
  { to: '/docs', label: 'API documentation' },
  { to: '/status', label: 'Service status' },
  { to: '/changelog', label: "What's new" },
];

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary';

/** Public Help Center landing page: topics, FAQ entry point and resource links. */
export default function PublicHelp() {
  const t = useLocalize();
  useDocumentTitle(copy(t, 'com_ui_help_doc_title', 'Help Center - Baanzon Chat'));

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-5 sm:py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {t('com_nav_help')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {copy(t, 'com_ui_help_title', 'Help Center')}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary">
          {copy(
            t,
            'com_ui_help_description',
            'Find answers about using Baanzon Chat, managing your account, and connecting through the API.',
          )}
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {TOPICS.map(({ icon: Icon, title, body, href, cta }) => (
            <div
              key={title}
              className="flex flex-col rounded-2xl border border-border-light bg-surface-secondary p-5"
            >
              <Icon className="size-5 text-text-secondary" aria-hidden="true" />
              <h2 className="mt-3 text-base font-medium text-text-primary">{title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-text-secondary">{body}</p>
              <Link
                to={href}
                className={`mt-4 inline-flex min-h-11 items-center text-sm font-medium text-accent-primary hover:underline ${focusRing}`}
              >
                {cta}
              </Link>
            </div>
          ))}
        </div>

        <div className="mt-10 rounded-2xl border border-border-light bg-surface-secondary p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-medium text-text-primary">
            <LifeBuoy className="size-4" aria-hidden="true" />
            {copy(t, 'com_ui_help_resources_title', 'More resources')}
          </h2>
          <ul className="mt-3 flex flex-col gap-1">
            {RESOURCES.map((resource) => (
              <li key={resource.to}>
                <Link
                  to={resource.to}
                  className={`inline-flex min-h-11 items-center text-sm text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
                >
                  {resource.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/welcome#faq"
                className={`inline-flex min-h-11 items-center gap-1.5 text-sm text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                <CircleHelp className="size-4" aria-hidden="true" />
                {t('com_marketing_faq')}
              </Link>
            </li>
          </ul>
        </div>
      </section>
    </MarketingLayout>
  );
}
