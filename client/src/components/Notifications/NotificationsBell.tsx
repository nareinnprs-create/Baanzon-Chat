import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { dataService } from 'librechat-data-provider';
import { Button, EmptyState, IconButton, Skeleton, useMediaQuery } from '@librechat/client';
import {
  AtSign,
  Bell,
  BookOpen,
  Bot,
  CalendarClock,
  Check,
  CheckCheck,
  Inbox,
  Share2,
  Trash2,
  X,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import type {
  TNotification,
  TNotificationDigestResponse,
  TNotificationType,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';
import { MOBILE_NAV_ACTIVITY_SLOT_ID } from '~/components/Nav/MobileBottomNav';
import { MOBILE_SHELL_MEDIA_QUERY } from '~/utils/viewport';
import useNotifications from '~/hooks/useNotifications';
import { notificationsPanelOpenAtom } from './atoms';
import { useFocusTrap, useLocalize } from '~/hooks';
import { cn } from '~/utils';

const PANEL_ID = 'activity-center-panel';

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

type NotificationFilter = 'all' | 'unread' | TNotificationType;

function LoadingState() {
  const localize = useLocalize();
  return (
    <div className="space-y-3 p-3" role="status" aria-live="polite">
      <span className="sr-only">{localize('com_ui_activity_center_loading')}</span>
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  const localize = useLocalize();
  return (
    <div role="alert">
      <EmptyState
        icon={AlertTriangle}
        title={localize('com_ui_activity_center_error')}
        action={
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {localize('com_ui_activity_center_retry')}
          </Button>
        }
        className="m-3"
      />
    </div>
  );
}

interface NotificationRowProps {
  notification: TNotification;
  onOpen: (notification: TNotification) => void;
  onMarkRead: (id: string) => void;
  onRemove: (id: string) => void;
}

function NotificationRow({ notification, onOpen, onMarkRead, onRemove }: NotificationRowProps) {
  const localize = useLocalize();
  const Icon = TYPE_ICONS[notification.type];
  const unread = !notification.read;

  return (
    <li
      className={cn(
        'flex items-start gap-3 border-l-2 px-3 py-3 transition-colors',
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
            {notification.link != null && notification.link !== '' && (
              <ArrowUpRight className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
            )}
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

/**
 * Activity Center. Mounted once from `Root.tsx`, so it renders as a floating
 * affordance pinned bottom-right rather than into a header slot the shell does
 * not expose to this feature.
 */
export default function NotificationsBell() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const [open, setOpen] = useAtom(notificationsPanelOpenAtom);
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [digest, setDigest] = useState<TNotificationDigestResponse | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);
  const [digestError, setDigestError] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), [setOpen]);
  useFocusTrap(panelRef, open, close);
  /** On the mobile shell the trigger lives inside the bottom nav (portaled),
   *  so it can never float over Search, the composer, or the drawer's New chat. */
  const isMobileShell = useMediaQuery(MOBILE_SHELL_MEDIA_QUERY);
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setNavSlot(isMobileShell ? document.getElementById(MOBILE_NAV_ACTIVITY_SLOT_ID) : null);
  }, [isMobileShell]);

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

  useEffect(() => {
    if (!open || isDisabled) {
      return;
    }
    let active = true;
    setDigestLoading(true);
    setDigestError(false);
    dataService
      .getNotificationDigest()
      .then((response) => {
        if (active) {
          setDigest(response);
        }
      })
      .catch(() => {
        if (active) {
          setDigestError(true);
        }
      })
      .finally(() => {
        if (active) {
          setDigestLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, isDisabled]);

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

  const groups = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const today: TNotification[] = [];
    const earlier: TNotification[] = [];
    filtered.forEach((notification) => {
      const created = new Date(notification.createdAt);
      if (!Number.isNaN(created.getTime()) && created.getTime() >= startOfToday.getTime()) {
        today.push(notification);
      } else {
        earlier.push(notification);
      }
    });
    return [
      { key: 'today', label: localize('com_ui_date_today'), items: today },
      {
        key: 'earlier',
        label: localize('com_ui_activity_center_earlier' as TranslationKeys, {
          defaultValue: 'Earlier',
        }),
        items: earlier,
      },
    ].filter((group) => group.items.length > 0);
  }, [filtered, localize]);

  if (isDisabled) {
    return null;
  }

  const badge = unreadCount > 99 ? '99+' : String(unreadCount);
  const triggerLabel =
    unreadCount > 0
      ? localize('com_ui_activity_center_unread', { 0: unreadCount })
      : localize('com_ui_activity_center');
  const liveMessage =
    unreadCount > 0
      ? localize('com_ui_activity_center_unread', { 0: unreadCount })
      : localize('com_ui_activity_center_no_unread' as TranslationKeys, {
          defaultValue: 'No unread notifications',
        });

  const handleOpen = (notification: TNotification) => {
    if (!notification.read) {
      markRead(notification.id);
    }
    if (notification.link != null && notification.link !== '') {
      setOpen(false);
      navigate(notification.link);
    }
  };

  const handleMarkRead = (id: string) => {
    markRead(id);
  };

  const handleMarkAllRead = () => {
    markAllRead();
    setFilter('all');
  };

  const chips: { key: NotificationFilter; label: string }[] = [
    { key: 'all', label: localize('com_ui_all_proper') },
    { key: 'unread', label: localize('com_ui_notification_unread') },
    ...presentTypes.map((type) => ({ key: type, label: localize(TYPE_LABEL_KEYS[type]) })),
  ];

  let panelContent: ReactNode;
  if (isLoading) {
    panelContent = <LoadingState />;
  } else if (isError) {
    panelContent = <ErrorState onRetry={refetch} />;
  } else if (notifications.length === 0) {
    panelContent = (
      <EmptyState icon={Bell} title={localize('com_ui_activity_center_empty')} className="m-3" />
    );
  } else if (filtered.length === 0) {
    panelContent = (
      <EmptyState
        icon={Inbox}
        description={localize('com_ui_activity_center_filter_empty' as TranslationKeys, {
          defaultValue: 'No notifications match this filter.',
        })}
        action={
          <Button variant="ghost" size="sm" onClick={() => setFilter('all')}>
            {localize('com_ui_clear')}
          </Button>
        }
        className="m-3"
      />
    );
  } else {
    panelContent = (
      <div>
        {groups.map((group) => {
          const headingId = `${PANEL_ID}-${group.key}`;
          return (
            <section key={group.key} aria-labelledby={headingId}>
              <h3
                id={headingId}
                className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary"
              >
                {group.label}
              </h3>
              <ul className="divide-y divide-border-light">
                {group.items.map((notification) => (
                  <NotificationRow
                    key={notification.id}
                    notification={notification}
                    onOpen={handleOpen}
                    onMarkRead={handleMarkRead}
                    onRemove={remove}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  const badgeNode =
    unreadCount > 0 ? (
      <span
        data-testid="activity-center-badge"
        className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-surface-destructive px-1 text-[10px] font-semibold leading-5 text-text-on-status"
        aria-hidden="true"
      >
        {badge}
      </span>
    ) : null;

  const navTrigger = (
    <button
      type="button"
      data-testid="activity-center-trigger"
      aria-label={triggerLabel}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? PANEL_ID : undefined}
      onClick={() => setOpen(!open)}
      className="relative flex h-14 w-full min-w-0 flex-1 items-center justify-center text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-text-primary"
    >
      <span className="relative inline-flex">
        <Bell className="size-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="activity-center-badge"
            className="absolute -right-2 -top-1.5 flex min-w-5 items-center justify-center rounded-full bg-surface-destructive px-1 text-[10px] font-semibold leading-5 text-text-on-status"
            aria-hidden="true"
          >
            {badge}
          </span>
        )}
      </span>
    </button>
  );

  let triggerNode: ReactNode = null;
  if (isMobileShell) {
    if (navSlot) {
      triggerNode = createPortal(navTrigger, navSlot);
    }
  } else {
    triggerNode = (
      <div className="fixed bottom-4 right-4 z-40">
        <IconButton
          variant="secondary"
          size="lg"
          shape="round"
          className="relative size-11 shadow-lg"
          label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? PANEL_ID : undefined}
          onClick={() => setOpen(!open)}
          data-testid="activity-center-trigger"
        >
          <Bell className="size-5" aria-hidden="true" />
          {badgeNode}
        </IconButton>
      </div>
    );
  }

  return (
    <>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveMessage}
      </span>
      {triggerNode}
      {open && (
        <>
          {isMobileShell && (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-40 bg-surface-overlay/40"
              onClick={close}
            />
          )}
          <div
            ref={panelRef}
            id={PANEL_ID}
            role="dialog"
            aria-modal="true"
            aria-label={localize('com_ui_activity_center_title')}
            style={
              isMobileShell ? { paddingBottom: 'env(safe-area-inset-bottom, 0px)' } : undefined
            }
            className={cn(
              'fixed z-50 flex flex-col overflow-hidden border border-border-light bg-surface-primary shadow-lg',
              isMobileShell
                ? 'inset-x-0 bottom-0 max-h-[85dvh] w-full rounded-t-2xl'
                : 'bottom-20 right-4 max-h-[min(75dvh,36rem)] w-96 max-w-[calc(100vw-2rem)] rounded-2xl',
            )}
          >
            <header className="flex items-center justify-between gap-2 border-b border-border-light px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-text-primary">
                  {localize('com_ui_activity_center_title')}
                </h2>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-status-info-subtle px-1.5 py-0.5 text-[11px] font-medium text-status-info">
                    {badge}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleMarkAllRead}
                  disabled={unreadCount === 0}
                  className="min-h-11 gap-1.5"
                >
                  <CheckCheck className="size-4" aria-hidden="true" />
                  {localize('com_ui_activity_center_mark_all_read')}
                </Button>
                <IconButton
                  variant="ghost"
                  size="sm"
                  shape="round"
                  className="min-h-11 min-w-11"
                  label={localize('com_ui_activity_center_close')}
                  onClick={close}
                >
                  <X className="size-4" aria-hidden="true" />
                </IconButton>
              </div>
            </header>
            {!isLoading && !isError && notifications.length > 0 && (
              <div
                role="group"
                aria-label={localize('com_ui_activity_center_filter_label' as TranslationKeys, {
                  defaultValue: 'Filter notifications',
                })}
                className="flex gap-1.5 overflow-x-auto border-b border-border-light px-3 py-2"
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
            )}
            <div className="min-h-0 flex-1 overflow-y-auto">
              <section
                aria-labelledby={`${PANEL_ID}-digest`}
                className="border-b border-border-light px-3 py-2"
              >
                <h3
                  id={`${PANEL_ID}-digest`}
                  className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary"
                >
                  {localize('com_ui_notification_digest_preview')}
                </h3>
                {(() => {
                  if (digestLoading) {
                    return (
                      <p aria-live="polite" className="text-xs text-text-secondary">
                        {localize('com_ui_notification_digest_preview_loading')}
                      </p>
                    );
                  }
                  if (digestError) {
                    return (
                      <p role="alert" className="text-xs text-text-secondary">
                        {localize('com_ui_notification_digest_preview_error')}
                      </p>
                    );
                  }
                  if (digest?.digest == null) {
                    return (
                      <p className="text-xs text-text-secondary">
                        {localize('com_ui_notification_digest_preview_empty')}
                      </p>
                    );
                  }
                  return (
                    <div data-testid="activity-center-digest" className="flex flex-col gap-0.5">
                      <p className="text-xs font-medium text-text-primary">{digest.digest.title}</p>
                      <p className="whitespace-pre-wrap text-xs text-text-secondary">
                        {digest.digest.body}
                      </p>
                      {digest.due && digest.preferences.digest === 'daily' && (
                        <p className="text-[11px] text-text-tertiary">
                          {localize('com_ui_notification_digest_due')}
                        </p>
                      )}
                    </div>
                  );
                })()}
              </section>
              {panelContent}
            </div>
          </div>
        </>
      )}
    </>
  );
}
