import { useCallback, useState } from 'react';
import { useAtom } from 'jotai';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, ListChecks, X } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { chatFirstRoleAtom } from '~/components/ChatFirst/state';
import { useLocalize } from '~/hooks';

export const ONBOARDING_CHECKLIST_KEY = 'baanzon.onboarding.checklist.v1';

type ChecklistItemId = 'role' | 'chat' | 'import' | 'tools';

type ChecklistState = {
  dismissed: boolean;
  done: Partial<Record<ChecklistItemId, boolean>>;
};

const ITEMS: ReadonlyArray<{
  id: ChecklistItemId;
  labelKey: TranslationKeys;
  href: string;
  manual: boolean;
}> = [
  {
    id: 'role',
    labelKey: 'com_ui_onboarding_checklist_item_role',
    href: '/onboarding#role',
    manual: false,
  },
  {
    id: 'chat',
    labelKey: 'com_ui_onboarding_checklist_item_chat',
    href: '/c/new',
    manual: true,
  },
  {
    id: 'import',
    labelKey: 'com_ui_onboarding_checklist_item_import',
    href: '/onboarding#import',
    manual: true,
  },
  {
    id: 'tools',
    labelKey: 'com_ui_onboarding_checklist_item_tools',
    href: '/tools',
    manual: true,
  },
];

function readState(): ChecklistState {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_CHECKLIST_KEY);
    if (!raw) return { dismissed: false, done: {} };
    const parsed = JSON.parse(raw) as Partial<ChecklistState>;
    return {
      dismissed: parsed.dismissed === true,
      done: parsed.done != null && typeof parsed.done === 'object' ? parsed.done : {},
    };
  } catch {
    return { dismissed: false, done: {} };
  }
}

function writeState(state: ChecklistState): void {
  try {
    window.localStorage.setItem(ONBOARDING_CHECKLIST_KEY, JSON.stringify(state));
  } catch {
    /* private mode: checklist works for this visit */
  }
}

export default function OnboardingChecklist({ className }: { className?: string }) {
  const localize = useLocalize();
  const [role] = useAtom(chatFirstRoleAtom);
  const [state, setState] = useState<ChecklistState>(readState);

  const update = useCallback((next: ChecklistState) => {
    setState(next);
    writeState(next);
  }, []);

  const toggle = (id: ChecklistItemId) => {
    const done = { ...state.done, [id]: !state.done[id] };
    update({ ...state, done });
  };

  if (state.dismissed) {
    return null;
  }

  const isDone = (id: ChecklistItemId) => (id === 'role' ? role != null : state.done[id] === true);
  const doneCount = ITEMS.filter((item) => isDone(item.id)).length;

  return (
    <section
      aria-label={localize('com_ui_onboarding_checklist_title')}
      data-testid="onboarding-checklist"
      className={
        className ?? 'rounded-2xl border border-border-light bg-surface-primary p-4 sm:p-5'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <ListChecks className="size-4" aria-hidden="true" />
            {localize('com_ui_onboarding_checklist_title')}
          </h2>
          <p
            className="mt-0.5 text-xs text-text-secondary"
            data-testid="onboarding-checklist-progress"
          >
            {localize('com_ui_onboarding_checklist_progress', {
              done: doneCount,
              total: ITEMS.length,
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => update({ ...state, dismissed: true })}
          aria-label={localize('com_ui_onboarding_checklist_dismiss')}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-tertiary"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-accent-primary transition-all"
          style={{ width: `${(doneCount / ITEMS.length) * 100}%` }}
        />
      </div>

      <ul className="mt-3 divide-y divide-border-light">
        {ITEMS.map((item) => {
          const done = isDone(item.id);
          return (
            <li
              key={item.id}
              data-testid={`onboarding-checklist-item-${item.id}`}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                {done ? (
                  <CheckCircle2
                    className="size-4 shrink-0 text-status-success"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
                )}
                <Link
                  to={item.href}
                  className="truncate text-sm text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  {localize(item.labelKey)}
                </Link>
              </div>
              <div className="flex items-center gap-1.5">
                {done && (
                  <span className="text-xs text-text-secondary">
                    {localize('com_ui_onboarding_checklist_done')}
                  </span>
                )}
                {item.manual && (
                  <button
                    type="button"
                    data-testid={`onboarding-checklist-toggle-${item.id}`}
                    onClick={() => toggle(item.id)}
                    className="min-h-8 rounded-full border border-border-light px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                  >
                    {done
                      ? localize('com_ui_onboarding_checklist_mark_undone')
                      : localize('com_ui_onboarding_checklist_mark_done')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
