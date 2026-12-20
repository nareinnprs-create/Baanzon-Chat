import { useMemo } from 'react';
import type { SettingsContextValue, SettingsTab, SettingEntry } from './types';
import type { TranslationKeys } from '~/hooks';
import { filterSettings } from './search';
import { GROUPS, TABS } from './types';
import { useLocalize } from '~/hooks';
import { registry } from './registry';
import Section from './Section';

interface ContentProps {
  activeTab: SettingsTab;
  query: string;
  ctx: SettingsContextValue;
}

function visible(entry: SettingEntry, ctx: SettingsContextValue): boolean {
  return !entry.show || entry.show(ctx);
}

function localizeText(localize: (key: TranslationKeys) => string, key: string): string {
  return localize(key as TranslationKeys);
}

export default function Content({ activeTab, query, ctx }: ContentProps) {
  const localize = useLocalize();
  const tab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const results = useMemo(
    () => (query.trim() ? filterSettings(registry, query, ctx, localize) : null),
    [query, ctx, localize],
  );

  if (results !== null) {
    return (
      <div aria-label={localize('com_ui_settings_results_aria')} aria-live="polite">
        {results.length === 0 ? (
          <p className="p-2 text-sm text-text-secondary">
            {localize('com_ui_settings_no_results')}
          </p>
        ) : (
          <div className="divide-y divide-border-light overflow-hidden rounded-xl border border-border-light text-sm text-text-primary">
            {results.map(({ entry, label }) => {
              const Cmp = entry.Component;
              const tabMeta = TABS.find((t) => t.id === entry.tab);
              const sectionMeta = tabMeta?.sections.find((s) => s.id === entry.section);
              const groupMeta = GROUPS.find((g) => g.id === tabMeta?.group);
              return (
                <div key={entry.id} className="px-4 py-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1 text-xs text-text-tertiary">
                    {groupMeta != null && (
                      <>
                        <span>{localize(groupMeta.labelKey)}</span>
                        <span aria-hidden="true">›</span>
                      </>
                    )}
                    {tabMeta != null && (
                      <>
                        <span>{localize(tabMeta.labelKey)}</span>
                        <span aria-hidden="true">›</span>
                      </>
                    )}
                    <span>{sectionMeta ? localize(sectionMeta.labelKey) : label}</span>
                  </div>
                  <Cmp />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {tab.sections.map((section) => {
        const entries = registry.filter(
          (e) => e.tab === tab.id && e.section === section.id && visible(e, ctx),
        );
        if (entries.length === 0) {
          return null;
        }
        return (
          <Section
            key={section.id}
            heading={localize(section.labelKey)}
            description={
              section.descriptionKey ? localizeText(localize, section.descriptionKey) : undefined
            }
            icon={section.icon}
            danger={section.danger}
          >
            {entries.map((e) => {
              const Cmp = e.Component;
              return (
                <div key={e.id} className="px-4 py-3">
                  <Cmp />
                </div>
              );
            })}
          </Section>
        );
      })}
    </div>
  );
}
