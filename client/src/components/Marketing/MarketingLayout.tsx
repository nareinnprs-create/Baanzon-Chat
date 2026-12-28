import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import Wordmark from '~/components/Brand/Wordmark';
import { localizeMarketing as copy } from './copy';
import { useLocalize } from '~/hooks';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary';

const mobileItem = `flex min-h-11 items-center rounded-xl px-3 text-sm text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary ${focusRing}`;

/**
 * Public shell for the marketing pages: no auth context, no app chrome.
 * Header stays sticky and the footer repeats the two actions a visitor
 * needs, so every page ends on a way forward.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  const t = useLocalize();
  const year = new Date().getFullYear();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current != null && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="min-h-[100dvh] bg-surface-primary text-text-primary">
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById('main-content');
          main?.focus();
          main?.scrollIntoView();
          window.history.replaceState(null, '', '#main-content');
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface-primary focus:px-4 focus:py-2 focus:text-text-primary focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-text-primary"
      >
        {t('com_marketing_skip')}
      </a>
      <header className="sticky top-0 z-40 border-b border-border-light bg-surface-primary">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-1.5 px-3 sm:gap-4 sm:px-5">
          <Link
            to="/welcome"
            aria-label={t('com_marketing_home_label')}
            className={`inline-flex min-h-11 shrink-0 items-center rounded ${focusRing}`}
          >
            <Wordmark />
          </Link>
          <nav
            aria-label={t('com_marketing_main_nav')}
            className="hidden items-center gap-7 text-sm md:flex"
          >
            <a
              href="/welcome#capabilities"
              className={`inline-flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
            >
              {t('com_marketing_product')}
            </a>
            <Link
              to="/plans"
              className={`inline-flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
            >
              {t('com_marketing_pricing')}
            </Link>
            <a
              href="/welcome#faq"
              className={`inline-flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
            >
              {t('com_marketing_faq')}
            </a>
          </nav>
          <div className="flex items-center gap-1 sm:gap-2">
            <Link
              to="/login"
              className={`hidden min-h-11 items-center rounded-full px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary sm:inline-flex ${focusRing}`}
            >
              {t('com_marketing_sign_in')}
            </Link>
            <Link
              to="/register"
              className={`inline-flex min-h-11 items-center rounded-full bg-accent-primary px-3 py-2 text-xs font-medium text-text-inverted transition-colors hover:bg-accent-primary/90 sm:px-4 sm:text-sm ${focusRing}`}
            >
              {t('com_marketing_start_free')}
            </Link>
            <div ref={menuRef} className="relative md:hidden">
              <button
                ref={menuButtonRef}
                type="button"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? 'mobile-marketing-menu' : undefined}
                aria-label={menuOpen ? t('com_ui_close') : t('com_ui_open')}
                onClick={() => setMenuOpen((open) => !open)}
                className={`inline-flex size-11 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary ${focusRing}`}
              >
                {menuOpen ? (
                  <X className="size-5" aria-hidden="true" />
                ) : (
                  <Menu className="size-5" aria-hidden="true" />
                )}
              </button>
              {menuOpen && (
                <div
                  id="mobile-marketing-menu"
                  className="absolute right-0 top-[calc(100%+0.75rem)] w-60 rounded-2xl border border-border-light bg-surface-primary p-2 shadow-[var(--shadow-popover)]"
                >
                  <nav aria-label={t('com_marketing_main_nav')} className="flex flex-col">
                    <a href="/welcome#capabilities" onClick={closeMenu} className={mobileItem}>
                      {t('com_marketing_product')}
                    </a>
                    <Link to="/plans" onClick={closeMenu} className={mobileItem}>
                      {t('com_marketing_pricing')}
                    </Link>
                    <a href="/welcome#faq" onClick={closeMenu} className={mobileItem}>
                      {t('com_marketing_faq')}
                    </a>
                    <div className="my-1 border-t border-border-light" aria-hidden="true" />
                    <Link to="/login" onClick={closeMenu} className={mobileItem}>
                      {t('com_marketing_sign_in')}
                    </Link>
                    <Link
                      to="/register"
                      onClick={closeMenu}
                      className={`${mobileItem} font-medium text-text-primary`}
                    >
                      {t('com_marketing_start_free')}
                    </Link>
                  </nav>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="focus:outline-none">
        {children}
      </main>
      <footer className="border-t border-border-light bg-surface-primary-alt">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:flex-row sm:justify-between sm:px-5 sm:py-12">
          <div className="max-w-xs space-y-3">
            <Wordmark />
            <p className="text-sm leading-6 text-text-secondary">{t('com_marketing_tagline')}</p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm sm:grid-cols-3 sm:gap-10">
            <div>
              <p className="font-medium text-text-primary">{t('com_marketing_product')}</p>
              <a
                href="/welcome#capabilities"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_capabilities')}
              </a>
              <Link
                to="/plans"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_pricing')}
              </Link>
              <a
                href="/welcome#faq"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_faq')}
              </a>
            </div>
            <div>
              <p className="font-medium text-text-primary">{t('com_marketing_account')}</p>
              <Link
                to="/login"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_sign_in')}
              </Link>
              <Link
                to="/register"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_create_account')}
              </Link>
              <a
                href="/privacy"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_marketing_privacy')}
              </a>
              <Link
                to="/help"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {t('com_nav_help')}
              </Link>
              <Link
                to="/docs"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_docs', 'API docs')}
              </Link>
              <Link
                to="/status"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_status', 'Status')}
              </Link>
              <Link
                to="/changelog"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_changelog', "What's new")}
              </Link>
            </div>
            <div>
              <p className="font-medium text-text-primary">
                {copy(t, 'com_marketing_trust_legal', 'Trust & legal')}
              </p>
              <Link
                to="/trust-center"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_trust_center', 'Trust Center')}
              </Link>
              <Link
                to="/dpa"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_dpa', 'DPA')}
              </Link>
              <Link
                to="/subprocessors"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_subprocessors', 'Subprocessors')}
              </Link>
              <Link
                to="/sla"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_sla', 'SLA')}
              </Link>
              <Link
                to="/support"
                className={`flex min-h-11 items-center rounded text-text-secondary transition-colors hover:text-text-primary ${focusRing}`}
              >
                {copy(t, 'com_marketing_support', 'Support')}
              </Link>
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-6xl border-t border-border-light px-4 py-6 text-xs text-text-secondary sm:px-5">
          {t('com_marketing_copyright', { 0: String(year) })}
        </div>
      </footer>
    </div>
  );
}
