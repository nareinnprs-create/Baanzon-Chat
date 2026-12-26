import { useAtom, useSetAtom } from 'jotai';
import { CHAT_FIRST_ROLE_PRESETS, type ChatFirstRoleId } from 'librechat-data-provider';
import {
  chatFirstRoleAtom,
  completeRoleOnboardingAtom,
  roleOnboardingDismissedAtom,
} from './state';
import { getChatFirstIcon, localizeOrFallback } from './utils';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * First-run role picker banner. Shown once when no role is selected; choosing
 * a role or dismissing it persists so it never blocks the composer again.
 */
export default function RoleOnboarding() {
  const localize = useLocalize();
  const [role, setRole] = useAtom(chatFirstRoleAtom);
  const [dismissed] = useAtom(roleOnboardingDismissedAtom);
  const completeOnboarding = useSetAtom(completeRoleOnboardingAtom);

  if (role != null || dismissed) {
    return null;
  }

  const selectRole = (id: ChatFirstRoleId) => {
    setRole(id);
    completeOnboarding({ role: id });
  };

  return (
    <section
      data-testid="chat-first-role-onboarding"
      aria-label={localizeOrFallback(localize, 'com_ui_role_onboarding_title', 'Choose your role')}
      className="mx-auto mb-2 w-full rounded-xl border border-border-light bg-surface-secondary p-3 md:max-w-3xl xl:max-w-4xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            {localizeOrFallback(localize, 'com_ui_role_onboarding_title', 'Choose your role')}
          </h2>
          <p className="text-xs text-text-secondary">
            {localizeOrFallback(
              localize,
              'com_ui_role_onboarding_desc',
              'Get starter prompts and recommended tools for how you work. You can change this anytime.',
            )}
          </p>
        </div>
        <button
          type="button"
          data-testid="role-onboarding-dismiss"
          onClick={() => completeOnboarding({ skipped: true })}
          className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          {localizeOrFallback(localize, 'com_ui_skip', 'Skip')}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
          const Icon = getChatFirstIcon(preset.icon);
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`role-onboarding-${preset.id}`}
              onClick={() => selectRole(preset.id as ChatFirstRoleId)}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border-light bg-surface-primary px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors',
                'hover:border-border-medium hover:bg-surface-hover hover:text-text-primary',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
