import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderKanban, MessageSquare, Telescope, Waves } from 'lucide-react';
import { useLocalize } from '~/hooks';

interface CapabilityCardsProps {
  /** Focuses the composer for the Chat card; omitted where no composer exists. */
  onAsk?: () => void;
}

/**
 * Four mode cards for the landing surface: Chat, Voice, Research and Workspace.
 * They never send a message on the user's behalf - Chat focuses the composer,
 * the rest navigate to surfaces that already exist.
 */
export default function CapabilityCards({ onAsk }: CapabilityCardsProps) {
  const localize = useLocalize();
  const navigate = useNavigate();

  const ask = useCallback(() => {
    if (onAsk) {
      onAsk();
      return;
    }
    const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="text-input"]');
    textarea?.focus();
  }, [onAsk]);

  const cards = [
    {
      id: 'chat',
      icon: MessageSquare,
      title: localize('com_ui_chat'),
      hint: localize('com_ui_cap_ask_hint'),
      onClick: ask,
    },
    {
      id: 'voice',
      icon: Waves,
      title: localize('com_ui_cap_talk'),
      hint: localize('com_ui_cap_talk_hint'),
      onClick: () => navigate('/voice'),
    },
    {
      id: 'research',
      icon: Telescope,
      title: localize('com_ui_cap_research'),
      hint: localize('com_ui_cap_research_hint'),
      onClick: () => navigate('/deep-research'),
    },
    {
      id: 'workspace',
      icon: FolderKanban,
      title: localize('com_ui_project_workspace'),
      hint: localize('com_ui_add_first_project'),
      onClick: () => navigate('/projects'),
    },
  ];

  return (
    <section
      aria-labelledby="landing-capabilities-heading"
      className="animate-fadeIn mt-5 flex w-full max-w-2xl flex-col items-center gap-2 px-4 motion-reduce:animate-none"
    >
      <h2 id="landing-capabilities-heading" className="sr-only">
        {localize('com_ui_explore')}
      </h2>
      <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {cards.map(({ id, icon: Icon, title, hint, onClick }) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            data-testid={`capability-card-${id}`}
            className="group flex min-h-20 flex-col items-start gap-1 rounded-2xl border border-border-light bg-surface-secondary p-3 text-left transition-colors hover:border-border-heavy hover:bg-surface-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary motion-reduce:transition-none sm:p-4"
          >
            <Icon
              className="size-4 text-text-secondary transition-colors group-hover:text-text-primary"
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-text-primary">{title}</span>
            <span className="line-clamp-2 text-xs text-text-secondary">{hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
