import { useState } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { Link } from 'react-router-dom';
import { ArrowLeft, Compass, Sparkles } from 'lucide-react';
import { Button } from '@librechat/client';
import { CHAT_FIRST_ROLE_PRESETS, type ChatFirstRoleId } from 'librechat-data-provider';
import {
  chatFirstRoleAtom,
  completeRoleOnboardingAtom,
} from '~/components/ChatFirst/state';
import { getChatFirstIcon, localizeOrFallback } from '~/components/ChatFirst/utils';
import OnboardingChecklist from './OnboardingChecklist';
import ImportWizard from './ImportWizard';
import ProductTour from './ProductTour';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Onboarding center: role setup, checklist, product tour replay and import wizard. */
export default function OnboardingCenter() {
  const localize = useLocalize();
  useDocumentTitle(`${localize('com_ui_onboarding_center_title')} | Baanzon Chat`);
  const [role, setRole] = useAtom(chatFirstRoleAtom);
  const completeRoleOnboarding = useSetAtom(completeRoleOnboardingAtom);
  const [replayTour, setReplayTour] = useState(false);

  const selectRole = (id: ChatFirstRoleId) => {
    setRole(id);
    completeRoleOnboarding({ role: id });
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-presentation text-text-primary">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link
              to="/c/new"
              className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {localize('com_ui_back')}
            </Link>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <Sparkles className="size-5 text-accent-primary" aria-hidden="true" />
              {localize('com_ui_onboarding_center_title')}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">
              {localize('com_ui_onboarding_center_description')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReplayTour(true)}
            data-testid="onboarding-replay-tour"
          >
            <Compass className="mr-1.5 size-4" aria-hidden="true" />
            {localize('com_ui_onboarding_tour_replay')}
          </Button>
        </header>

        <OnboardingChecklist />

        <section
          id="role"
          aria-label={localize('com_ui_onboarding_role_title')}
          className="rounded-2xl border border-border-light bg-surface-primary p-4 sm:p-5"
        >
          <h2 className="text-sm font-semibold text-text-primary">
            {localize('com_ui_onboarding_role_title')}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {localize('com_ui_onboarding_role_description')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
              const Icon = getChatFirstIcon(preset.icon);
              const active = role === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`onboarding-center-role-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => selectRole(preset.id as ChatFirstRoleId)}
                  className={cn(
                    'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    active
                      ? 'border-accent-primary bg-surface-tertiary text-text-primary'
                      : 'border-border-light bg-surface-secondary text-text-secondary hover:border-border-medium hover:text-text-primary',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle)}
                  {active && (
                    <span className="text-[10px] uppercase tracking-wide text-accent-primary">
                      {localize('com_ui_onboarding_role_selected')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section
          id="import"
          className="rounded-2xl border border-border-light bg-surface-primary p-4 sm:p-5"
        >
          <ImportWizard />
        </section>
      </div>
      {replayTour && <ProductTour forceOpen onClose={() => setReplayTour(false)} />}
    </div>
  );
}
