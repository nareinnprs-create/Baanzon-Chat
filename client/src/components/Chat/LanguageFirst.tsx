import { useLocalize } from '~/hooks';

/**
 * First-run language choice, offered once on the landing page.
 *
 * The interface is already translated into every scheduled language, but a new
 * user lands in English and has to find Settings to change it. Picking here
 * switches the whole app and the reply language in one tap; the choice is
 * remembered so the row never returns.
 *
 * Presentational on purpose: the language atom lives in the store barrel, and
 * importing that here broke the Landing test graph's import order.
 */
export const LANGUAGE_PICKED_KEY = 'baanzon.languagePicked';

const CHOICES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'en-US', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'mr', label: 'मराठी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം' },
];

export default function LanguageFirst({
  lang,
  onChoose,
}: {
  lang: string;
  onChoose: (code: string) => void;
}) {
  const localize = useLocalize();

  return (
    <section
      aria-labelledby="language-first-title"
      className="animate-fadeIn mt-4 flex w-full max-w-2xl flex-col items-center gap-2 px-4 motion-reduce:animate-none"
    >
      <h2 id="language-first-title" className="text-sm font-medium text-text-primary">
        {localize('com_ui_language_first_title')}
      </h2>
      <p className="text-center text-xs text-text-secondary">
        {localize('com_ui_language_first_hint')}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {CHOICES.map(({ code, label }) => (
          <button
            key={code}
            type="button"
            lang={code}
            onClick={() => onChoose(code)}
            aria-pressed={lang === code}
            data-testid={`language-first-${code}`}
            className="rounded-full border border-border-light bg-surface-secondary px-3 py-1.5 text-sm text-text-primary transition-colors hover:border-border-heavy hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary aria-pressed:border-border-heavy aria-pressed:bg-surface-tertiary"
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
