import { Button } from '@librechat/client';
import { useNavigate } from 'react-router-dom';
import { Activity, Clock, FolderOpen, Users } from 'lucide-react';
import type { ProjectWithContext } from './projectContext';
import { useLocalize } from '~/hooks';

function formatDateTime(value?: string | null): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

type ProjectActivityProps = {
  project: ProjectWithContext;
};

export default function ProjectActivity({ project }: ProjectActivityProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const memberCount = (project.members?.length ?? 0) + 1;
  const linkedCount =
    (project.knowledgeCollectionIds?.length ?? 0) + (project.fileIds?.length ?? 0);
  const stats = [
    {
      id: 'chats',
      label: localize('com_ui_project_stat_chats'),
      value: project.conversationCount ?? 0,
      icon: FolderOpen,
    },
    {
      id: 'members',
      label: localize('com_ui_project_stat_members'),
      value: memberCount,
      icon: Users,
    },
    {
      id: 'decisions',
      label: localize('com_ui_project_stat_decisions'),
      value: project.decisions?.length ?? 0,
      icon: Activity,
    },
    {
      id: 'knowledge',
      label: localize('com_ui_project_stat_knowledge'),
      value: linkedCount,
      icon: Clock,
    },
  ];

  const events = [
    {
      id: 'created',
      label: localize('com_ui_project_activity_created'),
      value: formatDateTime(project.createdAt),
    },
    {
      id: 'updated',
      label: localize('com_ui_project_activity_updated'),
      value: formatDateTime(project.updatedAt),
    },
    {
      id: 'last-chat',
      label: localize('com_ui_project_activity_last_chat'),
      value: formatDateTime(project.lastConversationAt),
    },
  ].filter((event) => event.value != null);

  const lastConversationAt = formatDateTime(project.lastConversationAt);

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="project-activity-stats-heading">
        <h2
          id="project-activity-stats-heading"
          className="text-sm font-semibold tracking-tight text-text-primary"
        >
          {localize('com_ui_project_activity_overview')}
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.id}
                className="flex flex-col gap-1 rounded-2xl border border-border-light bg-surface-secondary p-4"
              >
                <dt className="flex items-center gap-1.5 text-xs text-text-secondary">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {stat.label}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums tracking-tight text-text-primary">
                  {stat.value}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section
        aria-labelledby="project-activity-timeline-heading"
        className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
      >
        <h2
          id="project-activity-timeline-heading"
          className="text-sm font-semibold tracking-tight text-text-primary"
        >
          {localize('com_ui_project_activity_timeline')}
        </h2>
        {events.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            {localize('com_ui_project_activity_no_activity')}
          </p>
        ) : (
          <ol className="mt-3 flex flex-col gap-3">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm text-text-primary">{event.label}</span>
                <time className="text-xs tabular-nums text-text-secondary">{event.value}</time>
              </li>
            ))}
          </ol>
        )}
        {project.lastConversationId && lastConversationAt ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => navigate(`/c/${project.lastConversationId}`)}
          >
            {localize('com_ui_project_activity_open_last_chat')}
          </Button>
        ) : null}
      </section>
    </div>
  );
}
