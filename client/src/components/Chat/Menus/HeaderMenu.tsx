import { useRef, useState, useId } from 'react';
import { useSetAtom } from 'jotai';
import * as Ariakit from '@ariakit/react';
import { TooltipAnchor } from '@librechat/client';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import { BookmarkFilledIcon, BookmarkIcon } from '@radix-ui/react-icons';
import { Check, Ellipsis, MessageCircleDashed, PlusCircle, Search } from 'lucide-react';
import type { TStartupConfig } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import { commandPaletteOpenAtom, commandPaletteTabAtom } from '~/components/CommandPalette/state';
import { BookmarkContext } from '~/Providers/BookmarkContext';
import RecapButton from '~/components/Chat/Recap/RecapButton';
import useBookmarkItems from '~/hooks/Chat/useBookmarkItems';
import useTemporaryChat from '~/hooks/Chat/useTemporaryChat';
import useExportShare from '~/hooks/Chat/useExportShare';
import useMultiConvo from '~/hooks/Chat/useMultiConvo';
import { useHasAccess, useLocalize } from '~/hooks';
import ArenaButton from '~/components/Chat/Arena';
import PresetsMenu from './PresetsMenu';
import { cn } from '~/utils';

function ActionRow({
  label,
  icon,
  onClick,
  ariaChecked,
  ariaExpanded,
  testId,
  className,
  buttonRef,
}: {
  label: string;
  icon?: ReactNode;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  ariaChecked?: boolean;
  ariaExpanded?: boolean;
  testId?: string;
  className?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role={ariaChecked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={ariaChecked}
      aria-expanded={ariaExpanded}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-text-primary outline-none transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring-primary',
        className,
      )}
    >
      {icon != null && (
        <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

/**
 * A menu row that composes an existing feature trigger (Recap, Arena, Presets)
 * without re-implementing its behavior. Clicking the label forwards to the
 * composed button; the feature keeps ownership of its own popover.
 */
function ComposedActionRow({ label, children }: { label: string; children: ReactNode }) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  return (
    <div
      role="none"
      onClick={(event) => {
        const button = triggerRef.current?.querySelector('button');
        if (button != null && !button.contains(event.target as Node)) {
          button.click();
        }
      }}
      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-text-primary transition-colors hover:bg-surface-hover [&_button]:size-8 [&_button]:shrink-0 [&_button]:rounded-lg [&_button]:border-0 [&_button]:bg-transparent [&_button]:p-0 [&_button]:text-text-secondary [&_button]:shadow-none"
    >
      <span ref={triggerRef} className="contents">
        {children}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </div>
  );
}

/**
 * Header overflow. Collapses secondary actions behind one control on every
 * breakpoint, so the bar keeps only the sidebar toggle, activity mark, branch
 * tree, model selector, voice and new chat. Permission gates and behavior come
 * from the same hooks that drive the feature surfaces, so the two cannot drift.
 */
export default function HeaderMenu({
  startupConfig,
  className,
  readOnly = false,
  showPresets = false,
}: {
  startupConfig?: TStartupConfig;
  className?: string;
  readOnly?: boolean;
  showPresets?: boolean;
}) {
  const localize = useLocalize();
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const setPaletteOpen = useSetAtom(commandPaletteOpenAtom);
  const setPaletteTab = useSetAtom(commandPaletteTabAtom);

  const hasAccessToBookmarks = useHasAccess({
    permissionType: PermissionTypes.BOOKMARKS,
    permission: Permissions.USE,
  });
  const hasAccessToMultiConvo = useHasAccess({
    permissionType: PermissionTypes.MULTI_CONVO,
    permission: Permissions.USE,
  });
  const hasAccessToTemporaryChat = useHasAccess({
    permissionType: PermissionTypes.TEMPORARY_CHAT,
    permission: Permissions.USE,
  });

  const multiConvo = useMultiConvo();
  const temporary = useTemporaryChat();
  const bookmarks = useBookmarkItems({ enabled: hasAccessToBookmarks === true });
  const exportShare = useExportShare({
    isSharedButtonEnabled: startupConfig?.sharedLinksEnabled ?? false,
  });
  const popover = Ariakit.usePopoverStore({
    placement: 'bottom-end',
    open: isOpen,
    setOpen: setIsOpen,
  });

  const showBookmarks = hasAccessToBookmarks === true && bookmarks.show;
  const showCompare = hasAccessToMultiConvo === true && multiConvo.show;
  const showTemporary = hasAccessToTemporaryChat === true && temporary.show;
  const showRecap = !readOnly;
  const showArena = !readOnly && startupConfig != null;
  const exportItems = exportShare.show
    ? exportShare.items.filter((item) => item.show !== false)
    : [];

  const openPaletteAsk = () => {
    setPaletteTab('ask');
    setPaletteOpen(true);
    setIsOpen(false);
  };

  /** Mirrors the desktop share button, which surfaces an active link in its tooltip. */
  const triggerDescription = exportShare.hasSharedLink
    ? localize('com_ui_export_share_link_active')
    : localize('com_ui_more_options');

  return (
    <BookmarkContext.Provider value={{ bookmarks: bookmarks.bookmarks }}>
      <TooltipAnchor
        description={triggerDescription}
        render={
          <Ariakit.PopoverDisclosure
            store={popover}
            id="header-menu-button"
            data-testid="header-overflow-menu"
            aria-label={triggerDescription}
            className={cn(
              'relative inline-flex size-11 flex-shrink-0 items-center justify-center rounded-xl border border-border-light bg-presentation text-text-primary transition-colors hover:bg-surface-active-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              className,
            )}
          >
            <Ellipsis className="icon-md" aria-hidden="true" />
            {exportShare.hasSharedLink && (
              <span
                className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-status-info ring-2 ring-presentation"
                data-testid="header-menu-shared-link-indicator"
                aria-hidden="true"
              />
            )}
          </Ariakit.PopoverDisclosure>
        }
      />
      <Ariakit.Popover
        store={popover}
        portal
        gutter={8}
        unmountOnHide={false}
        aria-label={localize('com_ui_more_options')}
        className="z-50 w-64 rounded-xl border border-border-medium bg-surface-primary p-1.5 shadow-lg"
      >
        <div
          id={menuId}
          role="menu"
          aria-label={localize('com_ui_more_options')}
          className="flex flex-col gap-0.5"
        >
          <ActionRow
            label={localize('com_ui_recall')}
            icon={<Search className="size-4 text-text-secondary" />}
            onClick={openPaletteAsk}
            testId="header-menu-search-chats"
          />
          {showRecap && (
            <ComposedActionRow label={localize('com_ui_recap')}>
              <RecapButton />
            </ComposedActionRow>
          )}
          {showArena && (
            <ComposedActionRow label={localize('com_ui_arena')}>
              <ArenaButton startupConfig={startupConfig} />
            </ComposedActionRow>
          )}
          {showPresets && !readOnly && (
            <ComposedActionRow label={localize('com_endpoint_examples')}>
              <PresetsMenu />
            </ComposedActionRow>
          )}

          {(showBookmarks || showCompare) && (
            <div className="my-1 h-px bg-border-light" role="separator" />
          )}

          {showBookmarks && (
            <>
              <ActionRow
                label={localize('com_ui_bookmarks')}
                icon={
                  bookmarks.hasBookmarks ? (
                    <BookmarkFilledIcon className="size-4 text-text-secondary" />
                  ) : (
                    <BookmarkIcon className="size-4 text-text-secondary" />
                  )
                }
                ariaExpanded={bookmarksOpen}
                onClick={() => setBookmarksOpen((value) => !value)}
                testId="header-menu-bookmarks"
              />
              {bookmarksOpen && (
                <div
                  className="flex flex-col gap-0.5"
                  role="group"
                  aria-label={localize('com_ui_bookmarks')}
                >
                  {bookmarks.items.map((item, index) => (
                    <button
                      key={item.id ?? index}
                      ref={item.ref}
                      type="button"
                      role={item.ariaChecked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                      aria-checked={item.ariaChecked}
                      disabled={item.disabled}
                      onClick={(event) => {
                        item.onClick?.(event);
                        setIsOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-6 pr-2 text-left text-sm text-text-primary outline-none transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover disabled:opacity-50"
                    >
                      {item.icon != null && (
                        <span
                          className="flex size-4 shrink-0 items-center justify-center"
                          aria-hidden="true"
                        >
                          {item.icon}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {showCompare && (
            <ActionRow
              label={localize('com_ui_add_multi_conversation')}
              icon={<PlusCircle className="size-4 text-text-secondary" />}
              onClick={() => {
                multiConvo.addConversation();
                setIsOpen(false);
              }}
              testId="header-menu-multi-convo"
            />
          )}

          {(exportItems.length > 0 || showTemporary) && (
            <div className="my-1 h-px bg-border-light" role="separator" />
          )}

          {exportItems.map((item, index) => (
            <ActionRow
              key={item.id ?? index}
              label={item.label ?? ''}
              icon={item.icon}
              buttonRef={item.ref}
              onClick={(event) => {
                item.onClick?.(event);
                setIsOpen(false);
              }}
            />
          ))}

          {showTemporary && (
            <ActionRow
              label={localize('com_ui_temporary')}
              ariaChecked={temporary.isTemporary}
              className={temporary.isTemporary ? 'bg-surface-active' : undefined}
              icon={
                temporary.isTemporary ? (
                  <Check className="size-4 text-text-primary" />
                ) : (
                  <MessageCircleDashed className="size-4 text-text-secondary" />
                )
              }
              onClick={() => {
                temporary.toggle();
                setIsOpen(false);
              }}
              testId="header-menu-temporary"
            />
          )}
        </div>
      </Ariakit.Popover>
      {showBookmarks && bookmarks.dialog}
      {exportShare.dialogs}
    </BookmarkContext.Provider>
  );
}
