import { useDocumentTitle, useLocalize } from '~/hooks';
import { localizeMarketing as copy } from './copy';
import MarketingLayout from './MarketingLayout';

const RELEASES = [
  {
    version: '1.0.0',
    date: '2026-12-27',
    title: 'Chat-first workspace',
    items: [
      'Activity Center notifications with digest previews and per-type filters.',
      'Full-text search across messages, chats, files and agents.',
      'Offline and low-data mode with cached workspace data.',
      'Enterprise controls for SCIM, audit logs, retention, domains and compliance exports.',
    ],
  },
];

/** Public changelog / What's new page. */
export default function PublicChangelog() {
  const t = useLocalize();
  useDocumentTitle(copy(t, 'com_ui_changelog_doc_title', "What's new - Baanzon Chat"));

  return (
    <MarketingLayout>
      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-5 sm:py-16">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-text-secondary">
          {copy(t, 'com_ui_changelog_eyebrow', 'Release notes')}
        </p>
        <h1 className="font-display mt-3 text-4xl tracking-tight sm:text-5xl">
          {copy(t, 'com_ui_changelog_title', "What's new")}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary">
          {copy(
            t,
            'com_ui_changelog_description',
            'Highlights of recent improvements to Baanzon Chat.',
          )}
        </p>

        <ol className="mt-10 flex flex-col gap-8">
          {RELEASES.map((release) => (
            <li
              key={release.version}
              className="rounded-2xl border border-border-light bg-surface-secondary p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-medium text-text-primary">{release.title}</h2>
                <p className="text-xs text-text-secondary">
                  <span className="font-medium text-text-primary">{`v${release.version}`}</span>
                  {' · '}
                  <time dateTime={release.date}>{release.date}</time>
                </p>
              </div>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-text-secondary">
                {release.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </MarketingLayout>
  );
}
