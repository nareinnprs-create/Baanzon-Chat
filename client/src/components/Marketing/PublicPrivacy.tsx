import type { TranslationKeys } from '~/hooks';
import { useDocumentTitle, useLocalize } from '~/hooks';
import MarketingLayout from './MarketingLayout';

/**
 * Public privacy notice, linked from Settings > Data & Privacy and the footer.
 *
 * Written to the disclosure policy in modules-upgrade-plan.md §2.1.1: the facts
 * a person needs to decide (what is stored, why, who can read it, how long, how
 * to opt out, how to exercise DPDP rights) are stated plainly. The storage
 * design - envelope encryption, collection layout, admin tooling - is not, and
 * does not belong here.
 */
const SECTIONS: Array<{ heading: TranslationKeys; body: TranslationKeys[] }> = [
  { heading: 'com_privacy_section_data', body: ['com_privacy_data_1', 'com_privacy_data_2'] },
  { heading: 'com_privacy_section_why', body: ['com_privacy_why_1'] },
  { heading: 'com_privacy_section_who', body: ['com_privacy_who_1'] },
  { heading: 'com_privacy_section_how_long', body: ['com_privacy_retention_1'] },
  { heading: 'com_privacy_section_choice', body: ['com_privacy_choice_1', 'com_privacy_choice_2'] },
  { heading: 'com_privacy_section_rights', body: ['com_privacy_rights_1', 'com_privacy_rights_2'] },
];

export default function PublicPrivacy() {
  const t = useLocalize();
  useDocumentTitle(`${t('com_privacy_title')} - Baanzon Chat`);

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-3xl px-5 py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {t('com_privacy_eyebrow')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {t('com_privacy_title')}
        </h1>
        <p className="mt-5 text-base leading-7 text-text-secondary">{t('com_privacy_intro')}</p>

        {SECTIONS.map((section) => (
          <div key={section.heading} className="mt-10">
            <h2 className="text-lg font-semibold text-text-primary">{t(section.heading)}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-text-secondary">
              {section.body.map((line) => (
                <li key={line}>{t(line)}</li>
              ))}
            </ul>
          </div>
        ))}

        <p className="mt-10 text-xs leading-5 text-text-secondary">{t('com_privacy_contact')}</p>
      </section>
    </MarketingLayout>
  );
}
