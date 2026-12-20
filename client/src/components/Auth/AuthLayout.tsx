import { Check } from 'lucide-react';
import { useRecoilState } from 'recoil';
import { ThemeSelector } from '@librechat/client';
import type { TStartupConfig } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import LanguageFirst, { rememberLanguage } from '~/components/Chat/LanguageFirst';
import { ErrorMessage } from '~/components/Auth/ErrorMessage';
import Wordmark from '~/components/Brand/Wordmark';
import { BlinkAnimation } from './BlinkAnimation';
import languageStore from '~/store/language';
import { useLocalize } from '~/hooks';
import { Banner } from '../Banners';
import Footer from './Footer';

const BRAND_POINTS: ReadonlyArray<TranslationKeys> = [
  'com_auth_brand_point_1',
  'com_auth_brand_point_2',
  'com_auth_brand_point_3',
];

function AuthLayout({
  children,
  header,
  isFetching,
  startupConfig,
  startupConfigError,
  error,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  isFetching: boolean;
  startupConfig: TStartupConfig | null | undefined;
  startupConfigError: unknown | null | undefined;
  pathname: string;
  error: TranslationKeys | null;
}) {
  const localize = useLocalize();
  const [lang, setLang] = useRecoilState(languageStore.lang);

  const chooseLanguage = (code: string) => {
    setLang(code);
    rememberLanguage(code);
  };

  const hasStartupConfigError = startupConfigError !== null && startupConfigError !== undefined;
  const DisplayError = () => {
    if (hasStartupConfigError) {
      return (
        <div className="mx-auto mb-4 w-full max-w-md">
          <ErrorMessage>{localize('com_auth_error_login_server')}</ErrorMessage>
        </div>
      );
    } else if (error === 'com_auth_error_invalid_reset_token') {
      return (
        <div className="mx-auto mb-4 w-full max-w-md">
          <ErrorMessage>
            {localize('com_auth_error_invalid_reset_token')}{' '}
            <a
              className="font-semibold text-accent-primary hover:underline"
              href="/forgot-password"
            >
              {localize('com_auth_click_here')}
            </a>{' '}
            {localize('com_auth_to_try_again')}
          </ErrorMessage>
        </div>
      );
    } else if (error != null && error) {
      return (
        <div className="mx-auto mb-4 w-full max-w-md">
          <ErrorMessage>{localize(error)}</ErrorMessage>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="auth-brand-shell relative flex min-h-[100dvh] flex-col bg-surface-primary">
      <Banner />
      <div className="flex flex-1 lg:grid lg:grid-cols-[1.05fr_1fr]">
        {/* Brand panel - desktop only, using the theme-aware inverted surface so
            its copy keeps contrast in both light and dark modes. */}
        <aside className="relative hidden overflow-hidden bg-surface-inverted lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
          <div className="flex items-center gap-2 text-lg font-semibold tracking-tight text-text-inverted">
            <span>BAANZON</span>
            <span className="ml-2 text-sm font-medium tracking-[0.35em] text-text-inverted/60">
              CHAT
            </span>
          </div>
          <div className="max-w-md">
            <h2 className="text-3xl font-semibold leading-[1.15] tracking-tight text-text-inverted xl:text-4xl">
              {localize('com_auth_brand_headline')}
            </h2>
            <div className="mt-5 h-0.5 w-16 rounded-full bg-text-inverted/40" aria-hidden="true" />
            <p className="mt-4 text-base leading-7 text-text-inverted/70">
              {localize('com_auth_brand_subline')}
            </p>
          </div>
          <ul className="flex max-w-md flex-col gap-2.5 text-sm text-text-inverted/75">
            {BRAND_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <Check
                  className="mt-0.5 size-4 shrink-0 text-text-inverted/80"
                  aria-hidden="true"
                />
                <span>{localize(point)}</span>
              </li>
            ))}
          </ul>
        </aside>

        {/* Form column. `w-full` keeps the card centred when the brand panel
            is hidden below lg; without it the column shrinks to its content
            and the card sits against the left edge. */}
        <div className="relative flex w-full flex-col items-center px-4 py-4 sm:px-6 lg:w-auto lg:px-10 lg:py-6">
          <div className="flex w-full max-w-md items-center justify-between gap-2">
            <LanguageFirst lang={lang} onChoose={chooseLanguage} variant="compact" />
            <div className="flex shrink-0 items-center [&>div>div:first-child]:static [&>div>div:first-child]:m-0 [&>div]:bg-transparent [&>div]:pt-0 [&_button]:min-h-11 [&_button]:min-w-11">
              <ThemeSelector />
            </div>
          </div>

          <div className="flex w-full flex-1 flex-col items-center justify-center py-6 sm:py-8">
            <BlinkAnimation active={isFetching}>
              <div className="mb-4 flex h-10 items-center justify-center lg:hidden">
                <Wordmark />
              </div>
            </BlinkAnimation>
            <div className="mb-5 flex max-w-sm flex-col items-center gap-2 text-center lg:hidden">
              <p className="text-sm text-text-secondary">{localize('com_auth_brand_subline')}</p>
              <ul className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-text-tertiary">
                {BRAND_POINTS.map((point) => (
                  <li key={point} className="inline-flex items-center gap-1">
                    <Check className="size-3 shrink-0 text-accent-primary" aria-hidden="true" />
                    <span>{localize(point)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <DisplayError />
            <main className="flex w-full items-center justify-center sm:max-w-md">
              <div className="auth-card-enter w-full overflow-hidden px-1 py-2 sm:w-authPageWidth sm:max-w-full sm:rounded-3xl sm:border sm:border-border-light sm:bg-surface-primary sm:px-8 sm:py-8 sm:shadow-[var(--shadow-card)]">
                {!hasStartupConfigError && !isFetching && header && (
                  <h1
                    className="mb-6 text-center text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl"
                    style={{ userSelect: 'none' }}
                  >
                    {header}
                  </h1>
                )}
                {children}
              </div>
            </main>
          </div>

          <div className="w-full max-w-md">
            <Footer startupConfig={startupConfig} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default AuthLayout;
