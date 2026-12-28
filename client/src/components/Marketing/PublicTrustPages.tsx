import { Link } from 'react-router-dom';
import { ArrowRight, FileCheck2, LifeBuoy, ScrollText, ShieldCheck, Timer } from 'lucide-react';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { localizeMarketing as copy } from './copy';
import MarketingLayout from './MarketingLayout';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary';

const linkClass = `inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent-primary hover:underline ${focusRing}`;

const cardClass = 'rounded-2xl border border-border-light bg-surface-secondary p-5 sm:p-6';

function DocShell({
  eyebrowKey,
  eyebrowFallback,
  titleKey,
  titleFallback,
  docTitleKey,
  docTitleFallback,
  descriptionKey,
  descriptionFallback,
  children,
}: {
  eyebrowKey: string;
  eyebrowFallback: string;
  titleKey: string;
  titleFallback: string;
  docTitleKey: string;
  docTitleFallback: string;
  descriptionKey: string;
  descriptionFallback: string;
  children: React.ReactNode;
}) {
  const t = useLocalize();
  useDocumentTitle(copy(t, docTitleKey, docTitleFallback));
  return (
    <MarketingLayout>
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-5 sm:py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {copy(t, eyebrowKey, eyebrowFallback)}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {copy(t, titleKey, titleFallback)}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary">
          {copy(t, descriptionKey, descriptionFallback)}
        </p>
        <div className="mt-8 space-y-4">{children}</div>
      </section>
    </MarketingLayout>
  );
}

const TRUST_DOCS = [
  {
    to: '/dpa',
    icon: FileCheck2,
    titleKey: 'com_ui_trust_dpa_title',
    titleFallback: 'Data Processing Addendum',
    bodyKey: 'com_ui_trust_dpa_summary',
    bodyFallback:
      'How account data is processed, protected and deleted on behalf of your organization.',
  },
  {
    to: '/subprocessors',
    icon: ScrollText,
    titleKey: 'com_ui_trust_subprocessors_title',
    titleFallback: 'Subprocessors',
    bodyKey: 'com_ui_trust_subprocessors_summary',
    bodyFallback: 'Third-party infrastructure providers that may process data to run the service.',
  },
  {
    to: '/sla',
    icon: Timer,
    titleKey: 'com_ui_trust_sla_title',
    titleFallback: 'Service Level Agreement',
    bodyKey: 'com_ui_trust_sla_summary',
    bodyFallback:
      'Availability target, support response windows and credit process for paid plans.',
  },
  {
    to: '/support',
    icon: LifeBuoy,
    titleKey: 'com_ui_trust_support_title',
    titleFallback: 'Support Policy',
    bodyKey: 'com_ui_trust_support_summary',
    bodyFallback: 'Where to get help, expected response times and how issues are escalated.',
  },
];

export function PublicTrustCenter() {
  const t = useLocalize();
  return (
    <DocShell
      eyebrowKey="com_ui_trust_eyebrow"
      eyebrowFallback="Trust & legal"
      titleKey="com_ui_trust_title"
      titleFallback="Trust Center"
      docTitleKey="com_ui_trust_doc_title"
      docTitleFallback="Trust Center - Baanzon Chat"
      descriptionKey="com_ui_trust_description"
      descriptionFallback="Security, privacy and service commitments for Baanzon Chat. Documents on this page are working templates and are pending legal review."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {TRUST_DOCS.map(({ to, icon: Icon, titleKey, titleFallback, bodyKey, bodyFallback }) => (
          <Link
            key={to}
            to={to}
            className={`${cardClass} group flex flex-col transition-colors hover:border-border-medium ${focusRing}`}
          >
            <Icon className="size-5 text-text-secondary" aria-hidden="true" />
            <h2 className="mt-3 text-base font-medium text-text-primary">
              {copy(t, titleKey, titleFallback)}
            </h2>
            <p className="mt-2 flex-1 text-sm leading-6 text-text-secondary">
              {copy(t, bodyKey, bodyFallback)}
            </p>
            <span className={linkClass}>
              {copy(t, 'com_ui_trust_read_more', 'Read more')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>

      <div className={cardClass}>
        <h2 className="flex items-center gap-2 text-base font-medium text-text-primary">
          <ShieldCheck className="size-4" aria-hidden="true" />
          {copy(t, 'com_ui_trust_controls_title', 'Security controls in the product')}
        </h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          {copy(
            t,
            'com_ui_trust_controls_body',
            'Account sessions and devices can be reviewed and revoked from Settings → Account. Admins can export audit logs, configure retention and manage domains in Enterprise controls.',
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
          <Link to="/trust" className={linkClass}>
            {copy(t, 'com_ui_trust_open_workspace', 'Open in-app trust workspace')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <Link to="/status" className={linkClass}>
            {copy(t, 'com_ui_trust_open_status', 'Check service status')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </DocShell>
  );
}

const DPA_SECTIONS = [
  {
    titleKey: 'com_ui_trust_dpa_scope_title',
    titleFallback: '1. Scope and roles',
    bodyKey: 'com_ui_trust_dpa_scope_body',
    bodyFallback:
      'This addendum applies when an organization uses Baanzon Chat to process personal data. The organization is the controller and Opraiz acts as the processor for data submitted to the service.',
  },
  {
    titleKey: 'com_ui_trust_dpa_processing_title',
    titleFallback: '2. Processing instructions',
    bodyKey: 'com_ui_trust_dpa_processing_body',
    bodyFallback:
      'Data is processed only to provide, secure and support the service, or on documented instructions from the organization. Conversations are stored until deleted by the user or organization.',
  },
  {
    titleKey: 'com_ui_trust_dpa_subprocessors_title',
    titleFallback: '3. Subprocessors',
    bodyKey: 'com_ui_trust_dpa_subprocessors_body',
    bodyFallback:
      'Infrastructure providers listed on the Subprocessors page may process data to operate the service. The organization is notified before a new subprocessor handles production data.',
  },
  {
    titleKey: 'com_ui_trust_dpa_security_title',
    titleFallback: '4. Security measures',
    bodyKey: 'com_ui_trust_dpa_security_body',
    bodyFallback:
      'Access is limited to authorized operators. Product controls include session and device revocation, two-factor authentication, configurable audit retention and role-based access.',
  },
  {
    titleKey: 'com_ui_trust_dpa_requests_title',
    titleFallback: '5. Data subject requests',
    bodyKey: 'com_ui_trust_dpa_requests_body',
    bodyFallback:
      'Users can export or delete their account data from the product. Requests that require operator assistance are handled through the support channel.',
  },
  {
    titleKey: 'com_ui_trust_dpa_deletion_title',
    titleFallback: '6. Return and deletion',
    bodyKey: 'com_ui_trust_dpa_deletion_body',
    bodyFallback:
      'On termination, data is deleted according to the configured retention policy unless law requires continued storage.',
  },
];

export function PublicDpa() {
  const t = useLocalize();
  return (
    <DocShell
      eyebrowKey="com_ui_trust_eyebrow"
      eyebrowFallback="Trust & legal"
      titleKey="com_ui_trust_dpa_title"
      titleFallback="Data Processing Addendum"
      docTitleKey="com_ui_trust_dpa_doc_title"
      docTitleFallback="Data Processing Addendum - Baanzon Chat"
      descriptionKey="com_ui_trust_dpa_description"
      descriptionFallback="Template terms for organizations processing personal data through Baanzon Chat. Legal review and signature are required before execution."
    >
      {DPA_SECTIONS.map((section) => (
        <section key={section.titleKey} className={cardClass}>
          <h2 className="text-base font-medium text-text-primary">
            {copy(t, section.titleKey, section.titleFallback)}
          </h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            {copy(t, section.bodyKey, section.bodyFallback)}
          </p>
        </section>
      ))}
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <Link to="/subprocessors" className={linkClass}>
          {copy(t, 'com_ui_trust_subprocessors_title', 'Subprocessors')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        <Link to="/support" className={linkClass}>
          {copy(t, 'com_ui_trust_support_title', 'Support Policy')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </DocShell>
  );
}

const SUBPROCESSORS = [
  {
    name: 'Cloud infrastructure & hosting',
    purposeKey: 'com_ui_trust_subproc_hosting_purpose',
    purposeFallback: 'Application hosting, compute and content delivery.',
    locationKey: 'com_ui_trust_subproc_region',
    locationFallback: 'Configured by the deployment operator',
  },
  {
    name: 'MongoDB database hosting',
    purposeKey: 'com_ui_trust_subproc_database_purpose',
    purposeFallback: 'Primary storage for accounts, conversations and configuration.',
    locationKey: 'com_ui_trust_subproc_region',
    locationFallback: 'Configured by the deployment operator',
  },
  {
    name: 'Email delivery provider',
    purposeKey: 'com_ui_trust_subproc_email_purpose',
    purposeFallback: 'Verification, password reset and notification emails.',
    locationKey: 'com_ui_trust_subproc_region',
    locationFallback: 'Configured by the deployment operator',
  },
  {
    name: 'Payment processor',
    purposeKey: 'com_ui_trust_subproc_payments_purpose',
    purposeFallback: 'Subscription billing and payment receipts for paid plans.',
    locationKey: 'com_ui_trust_subproc_region',
    locationFallback: 'Configured by the deployment operator',
  },
];

export function PublicSubprocessors() {
  const t = useLocalize();
  return (
    <DocShell
      eyebrowKey="com_ui_trust_eyebrow"
      eyebrowFallback="Trust & legal"
      titleKey="com_ui_trust_subprocessors_title"
      titleFallback="Subprocessors"
      docTitleKey="com_ui_trust_subprocessors_doc_title"
      docTitleFallback="Subprocessors - Baanzon Chat"
      descriptionKey="com_ui_trust_subprocessors_description"
      descriptionFallback="Third-party providers that may process data to operate Baanzon Chat. The operator should confirm the exact providers and regions for each deployment before signing a DPA."
    >
      <div className={`${cardClass} overflow-x-auto`}>
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="border-b border-border-medium text-xs text-text-secondary">
            <tr>
              <th className="px-2 py-2 font-medium">
                {copy(t, 'com_ui_trust_subproc_provider', 'Provider')}
              </th>
              <th className="px-2 py-2 font-medium">
                {copy(t, 'com_ui_trust_subproc_purpose', 'Purpose')}
              </th>
              <th className="px-2 py-2 font-medium">
                {copy(t, 'com_ui_trust_subproc_location', 'Region')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-light">
            {SUBPROCESSORS.map((provider) => (
              <tr key={provider.name}>
                <td className="px-2 py-3 font-medium text-text-primary">{provider.name}</td>
                <td className="px-2 py-3 text-text-secondary">
                  {copy(t, provider.purposeKey, provider.purposeFallback)}
                </td>
                <td className="px-2 py-3 text-text-secondary">
                  {copy(t, provider.locationKey, provider.locationFallback)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm leading-6 text-text-secondary">
        {copy(
          t,
          'com_ui_trust_subprocessors_contact',
          'To object to a subprocessor or request the current list for your deployment, contact support.',
        )}
      </p>
      <Link to="/support" className={linkClass}>
        {copy(t, 'com_ui_trust_contact_support', 'Contact support')}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </DocShell>
  );
}

export function PublicSla() {
  const t = useLocalize();
  return (
    <DocShell
      eyebrowKey="com_ui_trust_eyebrow"
      eyebrowFallback="Trust & legal"
      titleKey="com_ui_trust_sla_title"
      titleFallback="Service Level Agreement"
      docTitleKey="com_ui_trust_sla_doc_title"
      docTitleFallback="Service Level Agreement - Baanzon Chat"
      descriptionKey="com_ui_trust_sla_description"
      descriptionFallback="Working template for paid-plan service commitments. Final targets, exclusions and credits require legal review before they become contractual."
    >
      <section className={cardClass}>
        <h2 className="text-base font-medium text-text-primary">
          {copy(t, 'com_ui_trust_sla_availability_title', 'Availability target')}
        </h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          {copy(
            t,
            'com_ui_trust_sla_availability_body',
            'Target monthly availability is 99.9% for the core chat and API service, measured excluding scheduled maintenance announced in advance and events outside our control.',
          )}
        </p>
      </section>
      <section className={cardClass}>
        <h2 className="text-base font-medium text-text-primary">
          {copy(t, 'com_ui_trust_sla_support_title', 'Support response targets')}
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-text-secondary">
          <li>
            {copy(
              t,
              'com_ui_trust_sla_support_critical',
              'Critical outage: first response within 4 business hours.',
            )}
          </li>
          <li>
            {copy(
              t,
              'com_ui_trust_sla_support_high',
              'High impact: first response within 1 business day.',
            )}
          </li>
          <li>
            {copy(
              t,
              'com_ui_trust_sla_support_normal',
              'Normal requests: first response within 3 business days.',
            )}
          </li>
        </ul>
      </section>
      <section className={cardClass}>
        <h2 className="text-base font-medium text-text-primary">
          {copy(t, 'com_ui_trust_sla_credits_title', 'Service credits')}
        </h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          {copy(
            t,
            'com_ui_trust_sla_credits_body',
            'Credit eligibility and amounts are defined in the signed order form. Claims must be submitted within 30 days of the incident with the affected time window.',
          )}
        </p>
      </section>
      <Link to="/status" className={linkClass}>
        {copy(t, 'com_ui_trust_open_status', 'Check service status')}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </DocShell>
  );
}

export function PublicSupport() {
  const t = useLocalize();
  return (
    <DocShell
      eyebrowKey="com_ui_trust_eyebrow"
      eyebrowFallback="Trust & legal"
      titleKey="com_ui_trust_support_title"
      titleFallback="Support Policy"
      docTitleKey="com_ui_trust_support_doc_title"
      docTitleFallback="Support Policy - Baanzon Chat"
      descriptionKey="com_ui_trust_support_description"
      descriptionFallback="How to reach the Baanzon Chat team, what to include in a report and when to expect a reply."
    >
      <section className={cardClass}>
        <h2 className="text-base font-medium text-text-primary">
          {copy(t, 'com_ui_trust_support_channels_title', 'Channels')}
        </h2>
        <ul className="mt-2 space-y-2 text-sm leading-6 text-text-secondary">
          <li>
            <Link to="/help" className={linkClass}>
              {copy(t, 'com_ui_trust_support_help_link', 'Help Center')}
            </Link>{' '}
            — {copy(t, 'com_ui_trust_support_help_desc', 'guides and common questions.')}
          </li>
          <li>
            <Link to="/status" className={linkClass}>
              {copy(t, 'com_ui_trust_support_status_link', 'Service status')}
            </Link>{' '}
            — {copy(t, 'com_ui_trust_support_status_desc', 'live readiness of the service.')}
          </li>
          <li>
            <a href="mailto:support@opraiz.com" className={linkClass}>
              {'support@opraiz.com'}
            </a>{' '}
            — {copy(t, 'com_ui_trust_support_email_desc', 'account, billing and technical issues.')}
          </li>
          <li>
            <a href="mailto:security@opraiz.com" className={linkClass}>
              {'security@opraiz.com'}
            </a>{' '}
            —{' '}
            {copy(
              t,
              'com_ui_trust_support_security_desc',
              'security reports and vulnerability disclosure.',
            )}
          </li>
        </ul>
      </section>
      <section className={cardClass}>
        <h2 className="text-base font-medium text-text-primary">
          {copy(t, 'com_ui_trust_support_report_title', 'Reporting an issue')}
        </h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          {copy(
            t,
            'com_ui_trust_support_report_body',
            'Include your account email, the time of the issue, what you expected, what happened and any request ID shown in the error. Do not send passwords or API keys.',
          )}
        </p>
      </section>
      <Link to="/trust-center" className={linkClass}>
        {copy(t, 'com_ui_trust_title', 'Trust Center')}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </DocShell>
  );
}
