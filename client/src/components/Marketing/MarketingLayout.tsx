/* Marketing copy is authored and reviewed as English content, then localized
   through the content pipeline rather than the runtime UI catalogue. */
/* eslint-disable i18next/no-literal-string */
import { Link } from 'react-router-dom';
import Wordmark from '~/components/Brand/Wordmark';

/**
 * Public shell for the marketing pages: no auth context, no app chrome.
 * Header stays sticky and the footer repeats the two actions a visitor
 * needs, so every page ends on a way forward.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-surface-primary text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface-primary focus:px-4 focus:py-2 focus:text-text-primary focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-text-primary"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-border-light bg-surface-primary">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Link to="/welcome" aria-label="Baanzon Chat home" className="shrink-0">
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-7 text-sm md:flex">
            <a href="/welcome#capabilities" className="text-text-secondary hover:text-text-primary">
              Product
            </a>
            <Link to="/plans" className="text-text-secondary hover:text-text-primary">
              Pricing
            </Link>
            <a href="/welcome#faq" className="text-text-secondary hover:text-text-primary">
              FAQ
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="rounded-full px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="rounded-full bg-surface-submit px-4 py-2 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover"
            >
              Start free
            </Link>
          </div>
        </div>
      </header>
      <main id="main-content">{children}</main>
      <footer className="border-t border-border-light bg-surface-primary-alt">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 sm:flex-row sm:justify-between">
          <div className="max-w-xs space-y-3">
            <Wordmark />
            <p className="text-sm leading-6 text-text-secondary">
              AI chat, voice, images and research — built for India, in your language.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-10 text-sm">
            <div className="space-y-2">
              <p className="font-medium text-text-primary">Product</p>
              <a
                href="/welcome#capabilities"
                className="block text-text-secondary hover:text-text-primary"
              >
                Capabilities
              </a>
              <Link to="/plans" className="block text-text-secondary hover:text-text-primary">
                Pricing
              </Link>
              <a href="/welcome#faq" className="block text-text-secondary hover:text-text-primary">
                FAQ
              </a>
            </div>
            <div className="space-y-2">
              <p className="font-medium text-text-primary">Account</p>
              <Link to="/login" className="block text-text-secondary hover:text-text-primary">
                Sign in
              </Link>
              <Link to="/register" className="block text-text-secondary hover:text-text-primary">
                Create account
              </Link>
              <a href="/privacy" className="block text-text-secondary hover:text-text-primary">
                Privacy
              </a>
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-6xl border-t border-border-light px-5 py-6 text-xs text-text-secondary">
          © {new Date().getFullYear()} Baanzon Chat
        </div>
      </footer>
    </div>
  );
}
