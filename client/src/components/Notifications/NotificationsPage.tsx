import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  AtSign,
  Bell,
  BookOpen,
  Bot,
  CalendarClock,
  Check,
  CheckCheck,
  Inbox,
  Settings,
  Share2,
  Trash2,
} from 'lucide-react';
import { Button, EmptyState, IconButton, Spinner } from '@librechat/client';
import type { TNotification, TNotificationType } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { WorkspaceShell } from '~/components/Workspace';
import useNotifications from '~/hooks/useNotifications';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type NotificationFilter = 'all' | 'unread' | TNotificationType;

const TYPE_ICONS: Record<TNotificationType, LucideIcon> = {
  system: Bell,
  agent_run: Bot,
  mention: AtSign,
  share: Share2,
  schedule: CalendarClock,
  knowledge: BookOpen,
};

const TYPE_LABEL_KEYS: Record<TNotificationType, TranslationKeys> = {
  system: 'com_ui_notification_type_system',
  agent_run: 'com_ui_notification_type_agent_run',
  mention: 'com_ui_notification_type_mention',
  share: 'com_ui_notification_type_share',
  schedule: 'com_ui_notification_type_schedule',
  knowledge: 'com_ui_notification_type_knowledge',
};

const TYPE_ORDER: TNotificationType[] = [
  'agent_run',
  'mention',
  'share',
  'schedule',
  'knowledge',
  'system',
];

/** Opens the shell settings dialog, where NotificationPreferences lives. */
function openSettingsDialog() {
  const trigger = document.querySelector<HTMLElement>('[data-testid="nav-user"]');
  if (trigger == null) {
    return;
  }
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    trigger.click();
    window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-testid="nav-settings"]')?.click();
    }, 150);
    return;
  }
  document.querySelector<HTMLElement>('[data-testid="nav-settings"]')?.click();
}

function NotificationListItem({
  notification,
  onOpen,
  onMarkRead,
  onRemove,
}: {
  notification: TNotification;
  onOpen: (notification: TNotification) => void;
  onMarkRead: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const localize = useLocalize();
  const Icon = TYPE_ICONS[notification.type];
  const unread = !notification.read;

  return (
    <li
      className={cn(
        'flex items-start gap-3 border-l-2 px-4 py-3 transition-colors',
        unread
          ? 'border-accent-primary bg-surface-secondary'
          : 'border-transparent bg-surface-primary hover:bg-surface-hover',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
          unread
            ? 'bg-status-info-subtle text-status-info'
            : 'bg-surface-tertiary text-text-secondary',
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onOpen(notification)}
          className="block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          <span className="flex items-center gap-1.5">
            {unread && (
              <span className="size-2 shrink-0 rounded-full bg-status-info" aria-hidden="true" />
            )}
            <span
              className={cn(
                'truncate text-sm text-text-primary',
                unread ? 'font-semibold' : 'font-medium',
              )}
            >
              {notification.title}
            </span>
            {unread && <span className="sr-only">{localize('com_ui_notification_unread')}</span>}
          </span>
          {notification.body != null && (
            <span className="mt-0.5 block text-xs text-text-secondary">{notification.body}</span>
          )}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-surface-tertiary px-1.5 py-0.5 text-[11px] uppercase tracking-wide text-text-tertiary">
            {localize(TYPE_LABEL_KEYS[notification.type])}
          </span>
          <time dateTime={notification.createdAt} className="text-[11px] text-text-tertiary">
            {new Date(notification.createdAt).toLocaleString()}
          </time>
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-1">
        {unread && (
          <IconButton
            variant="ghost"
            size="xs"
            shape="round"
            label={localize('com_ui_notification_mark_read')}
            onClick={() => onMarkRead(notification.id)}
          >
            <Check className="size-3.5" aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          variant="ghost"
          size="xs"
          shape="round"
          label={localize('com_ui_notification_delete')}
          onClick={() => onRemove(notification.id)}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  );
}

/** Full-page Activity Center at `/notifications`. */
export default function NotificationsPage() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const {
    notifications,
    unreadCount,
    isLoading,
    isError,
    isDisabled,
    refetch,
    markRead,
    markAllRead,
    remove,
  } = useNotifications();

  const presentTypes = useMemo(() => {
    const seen = new Set<TNotificationType>();
    notifications.forEach((notification) => seen.add(notification.type));
    return TYPE_ORDER.filter((type) => seen.has(type));
  }, [notifications]);

  const filtered = useMemo(() => {
    if (filter === 'all') {
      return notifications;
    }
    if (filter === 'unread') {
      return notifications.filter((notification) => !notification.read);
    }
    return notifications.filter((notification) => notification.type === filter);
  }, [notifications, filter]);

  const handleOpen = (notification: TNotification) => {
    if (!notification.read) {
      markRead(notification.id);
    }
    if (notification.link != null && notification.link !== '') {
      navigate(notification.link);
    }
  };

  const chips: { key: NotificationFilter; label: string }[] = [
    { key: 'all', label: localize('com_ui_all_proper') },
    { key: 'unread', label: localize('com_ui_notification_unread') },
    ...presentTypes.map((type) => ({ key: type, label: localize(TYPE_LABEL_KEYS[type]) })),
  ];

  let body: React.ReactNode;
  if (isDisabled) {
    body = (
      <EmptyState icon={Bell} title={localize('com_ui_activity_center_empty')} className="m-4" />
    );
  } else if (isLoading) {
    body = (
      <div role="status" aria-live="polite" className="flex items-center gap-2 p-6 text-sm text-text-secondary">
        <Spinner className="size-4" aria-hidden="true" />
        {localize('com_ui_activity_center_loading')}
      </div>
    );
  } else if (isError) {
    body = (
      <div role="alert" className="p-4">
        <EmptyState
          icon={AlertTriangle}
          title={localize('com_ui_activity_center_error')}
          action={
            <Button variant="secondary" size="sm" onClick={refetch}>
              {localize('com_ui_activity_center_retry')}
            </Button>
          }
        />
      </div>
    );
  } else if (notifications.length === 0) {
    body = <EmptyState icon={Bell} title={localize('com_ui_activity_center_empty')} className="m-4" />;
  } else {
    body = (
      <>
        <div
          role="group"
          aria-label={localize('com_ui_activity_center_filter_label')}
          className="flex flex-wrap gap-1.5 border-b border-border-light px-4 py-3"
        >
          {chips.map((chip) => {
            const active = filter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(chip.key)}
                className={cn(
                  'shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  active
                    ? 'border-accent-primary bg-accent-primary text-text-inverted'
                    : 'border-border-light bg-surface-primary text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={Inbox}
              title={localize('com_ui_activity_center_filter_empty')}
              action={
                <Button variant="ghost" size="sm" onClick={() => setFilter('all')}>
                  {localize('com_ui_clear')}
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border-light">
            {filtered.map((notification) => (
              <NotificationListItem
                key={notification.id}
                notification={notification}
                onOpen={handleOpen}
                onMarkRead={markRead}
                onRemove={remove}
              />
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <WorkspaceShell
      title={localize('com_ui_activity_center_title')}
      description={localize('com_ui_settings_section_notifications')}
      icon={<Bell className="size-4" aria-hidden="true" />}
      contentClassName="p-0"
      actions={
        <>
          {!isDisabled && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openSettingsDialog()}
            >
              <Settings className="size-3.5" aria-hidden="true" />
              {localize('com_ui_notification_preferences')}
            </Button>
          )}
          {!isDisabled && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={markAllRead}
              disabled={isLoading || isError || unreadCount === 0}
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              {localize('com_ui_activity_center_mark_all_read')}
            </Button>
          )}
        </>
      }
    >
      {body}
    </WorkspaceShell>
  );
}
