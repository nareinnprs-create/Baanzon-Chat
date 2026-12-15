import { useCallback, useState } from 'react';
import { useRecoilState } from 'recoil';
import { useLocalize } from '~/hooks';
import store from '~/store';

/**
 * First-run language choice, offered once on the landing page.
 *
 * The interface is already translated into every scheduled language, but a new
 * user lands in English and has to find Settings to change it. Picking here
 * switches the whole app and the reply language in one tap; the choice is
 * remembered so the row never returns.
 */
const PICKED_KEY = 'baanzon.languagePicked';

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

function alreadyPicked(): boolean {
  try {
    return window.localStorage.getItem(PICKED_KEY) != null;
  } catch {
    /** Private mode: showing the row again is harmless. */
    return false;
  }
}

export default function LanguageFirst() {
  const localize = useLocalize();
  const [lang, setLang] = useRecoilState(store.lang);
  const [hidden, setHidden] = useState(alreadyPicked);

  const choose = useCallback(
    (code: string) => {
      setLang(code);
      try {
        window.localStorage.setItem(PICKED_KEY, code);
      } catch {
        /** Nothing to remember without storage; the switch still happens. */
      }
      setHidden(true);
    },
    [setLang],
  );

  if (hidden) {
    return null;
  }

  return (
    <section
      aria-labelledby="language-first-title"
      className="animate-fadeIn mt-4 flex w-full max-w-2xl flex-col items-center gap-2 px-4"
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
            onClick={() => choose(code)}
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
