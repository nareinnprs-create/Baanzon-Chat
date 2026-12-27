import { useId } from 'react';
import { ChevronDown, Globe } from 'lucide-react';
import { useLocalize } from '~/hooks';

/**
 * First-run language choice, offered once on the landing page and as a compact
 * selector on the auth screens.
 *
 * The interface is already translated into every scheduled language, but a new
 * user lands in English and has to find Settings to change it. Picking here
 * switches the whole app and the reply language in one tap; the choice is
 * remembered so the first-run prompt never returns.
 *
 * Presentational on purpose: the language atom lives in the store barrel, and
 * importing that here broke the Landing test graph's import order.
 */
export const LANGUAGE_PICKED_KEY = 'baanzon.languagePicked';

export const LANGUAGE_CHOICES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'en-US', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'mr', label: 'मराठी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം' },
  { code: 'gu', label: 'ગુજરાતી' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ' },
  { code: 'or', label: 'ଓଡ଼ିଆ' },
  { code: 'as', label: 'অসমীয়া' },
  { code: 'ur', label: 'اردو' },
  { code: 'mai', label: 'मैथिली' },
  { code: 'sat', label: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { code: 'ks', label: 'کٲشُر' },
];

export function rememberLanguage(code: string): void {
  try {
    window.localStorage.setItem(LANGUAGE_PICKED_KEY, code);
  } catch {
    /** Nothing to remember without storage; the switch still happens. */
  }
}

function isSelectedLanguage(lang: string, code: string): boolean {
  if (lang === code) {
    return true;
  }
  return code === 'en-US' && (lang === 'en' || lang.startsWith('en-'));
}

export default function LanguageFirst({
  lang,
  onChoose,
  variant = 'first-run',
  className = '',
}: {
  lang: string;
  onChoose: (code: string) => void;
  variant?: 'first-run' | 'compact';
  className?: string;
}) {
  const localize = useLocalize();
  const selectId = useId();
  const selectedCode =
    LANGUAGE_CHOICES.find(({ code }) => isSelectedLanguage(lang, code))?.code ?? 'en-US';

  if (variant === 'compact') {
    return (
      <div className={`flex items-center gap-1.5 ${className}`.trim()}>
        <label htmlFor={selectId} className="sr-only">
          {localize('com_nav_language')}
        </label>
        <Globe className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <select
          id={selectId}
          value={selectedCode}
          onChange={(event) => onChoose(event.target.value)}
          data-testid="language-first-select"
          className="min-h-11 max-w-[9.5rem] cursor-pointer truncate rounded-full border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary transition-colors hover:border-border-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          {LANGUAGE_CHOICES.map(({ code, label }) => (
            <option key={code} value={code} lang={code}>
              {label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="language-first-title"
      className={`animate-fadeIn mt-4 flex w-full max-w-md flex-col items-center gap-2 px-1 motion-reduce:animate-none ${className}`.trim()}
    >
      <label
        htmlFor={selectId}
        id="language-first-title"
        className="text-sm font-medium text-text-primary"
      >
        {localize('com_ui_language_first_title')}
      </label>
      <p id="language-first-hint" className="text-center text-xs text-text-secondary">
        {localize('com_ui_language_first_hint')}
      </p>
      <div className="relative w-full max-w-xs">
        <Globe
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <select
          id={selectId}
          aria-describedby="language-first-hint"
          value={selectedCode}
          onChange={(event) => onChoose(event.target.value)}
          data-testid="language-first-select"
          className="min-h-11 w-full cursor-pointer appearance-none rounded-full border border-border-light bg-surface-secondary py-2 pl-9 pr-8 text-sm text-text-primary transition-colors hover:border-border-heavy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          {LANGUAGE_CHOICES.map(({ code, label }) => (
            <option key={code} value={code} lang={code}>
              {label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
      </div>
    </section>
  );
}
