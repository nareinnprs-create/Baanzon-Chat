import type { TStartupConfig } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

function Footer({ startupConfig }: { startupConfig: TStartupConfig | null | undefined }) {
  const localize = useLocalize();
  if (!startupConfig) {
    return null;
  }
  const privacyPolicy = startupConfig.interface?.privacyPolicy;
  const termsOfService = startupConfig.interface?.termsOfService;

  const privacyPolicyRender = privacyPolicy?.externalUrl && (
    <a
      className="inline-flex min-h-11 items-center rounded px-1 text-sm text-accent-primary underline decoration-transparent transition-colors hover:text-accent-primary-hover hover:decoration-accent-primary-hover focus-visible:text-accent-primary-hover focus-visible:decoration-accent-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      href={privacyPolicy.externalUrl}
      rel="noreferrer"
    >
      {localize('com_ui_privacy_policy')}
    </a>
  );

  const termsOfServiceRender = termsOfService?.externalUrl && (
    <a
      className="inline-flex min-h-11 items-center rounded px-1 text-sm text-accent-primary underline decoration-transparent transition-colors hover:text-accent-primary-hover hover:decoration-accent-primary-hover focus-visible:text-accent-primary-hover focus-visible:decoration-accent-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
      href={termsOfService.externalUrl}
      rel="noreferrer"
    >
      {localize('com_ui_terms_of_service')}
    </a>
  );

  if (!privacyPolicyRender && !termsOfServiceRender) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0 py-2 text-center"
      role="contentinfo"
    >
      {privacyPolicyRender}
      {privacyPolicyRender && termsOfServiceRender && (
        <span aria-hidden="true" className="h-3 w-px bg-border-medium" />
      )}
      {termsOfServiceRender}
    </div>
  );
}

export default Footer;
