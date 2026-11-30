import type { TranslationKeys } from '~/hooks';
import { useDocumentTitle, useLocalize } from '~/hooks';
import MarketingLayout from './MarketingLayout';

const RULES: TranslationKeys[] = [
  'com_lucky_rule_1',
  'com_lucky_rule_2',
  'com_lucky_rule_3',
  'com_lucky_rule_4',
  'com_lucky_rule_5',
  'com_lucky_rule_6',
  'com_lucky_rule_7',
  'com_lucky_rule_8',
];

/** Public official-rules page, linked from the campaign and the landing. */
export default function PublicDrawRules() {
  const t = useLocalize();
  useDocumentTitle(`${t('com_lucky_rules_title')} — Baanzon Chat`);

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-3xl px-5 py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {t('com_lucky_public_eyebrow')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {t('com_lucky_rules_title')}
        </h1>
        <p className="mt-5 text-base leading-7 text-text-secondary">{t('com_lucky_sub')}</p>
        <ul className="mt-8 list-disc space-y-3 pl-5 text-sm leading-6 text-text-secondary">
          {RULES.map((rule) => (
            <li key={rule}>{t(rule)}</li>
          ))}
        </ul>
        <p className="mt-8 text-xs leading-5 text-text-secondary">
          {t('com_lucky_rules_promoter')}
        </p>
      </section>
    </MarketingLayout>
  );
}
