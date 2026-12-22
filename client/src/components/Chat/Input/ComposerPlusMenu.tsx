import * as Ariakit from '@ariakit/react';
import { CHAT_FIRST_ROLE_PRESETS } from 'librechat-data-provider';
import { Check, GitCompare, ImagePlus, Paperclip, Plus, Settings2 } from 'lucide-react';
import type { ChatFirstRoleId, ChatFirstToolMeta } from 'librechat-data-provider';
import { getChatFirstIcon, localizeOrFallback } from '~/components/ChatFirst/utils';
import { useShortcutDisplay } from '~/hooks/useKeyboardShortcuts';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface ComposerPlusMenuProps {
  onAttach: () => void;
  canAttach: boolean;
  onOpenTools: () => void;
  onPromptLab: () => void;
  canPromptLab: boolean;
  onImageGen: () => void;
  disabled?: boolean;
  quickTools?: ChatFirstToolMeta[];
  onSelectQuickTool?: (tool: ChatFirstToolMeta) => void;
  activeRole?: ChatFirstRoleId | null;
  onSelectRole?: (role: ChatFirstRoleId | null) => void;
}

const itemClasses = cn(
  'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-text-primary outline-none',
  'transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover data-[active-item]:bg-surface-hover',
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
);

/**
 * The composer's single add entry point: attach files, tools, Prompt Lab and
 * Image Gen live behind one `+` menu instead of competing with the toolbar.
 */
export default function ComposerPlusMenu({
  onAttach,
  canAttach,
  onOpenTools,
  onPromptLab,
  canPromptLab,
  onImageGen,
  disabled = false,
  quickTools = [],
  onSelectQuickTool,
  activeRole = null,
  onSelectRole,
}: ComposerPlusMenuProps) {
  const localize = useLocalize();
  const uploadShortcut = useShortcutDisplay('uploadFile');
  const menu = Ariakit.useMenuStore({ placement: 'top-start', focusLoop: true });
  const isOpen = menu.useState('open');

  return (
    <Ariakit.MenuProvider store={menu}>
      <Ariakit.MenuButton
        disabled={disabled}
        data-testid="composer-plus-button"
        aria-label={localize('com_ui_add')}
        className={cn(
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border-light',
          'text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
          isOpen && 'bg-surface-hover text-text-primary',
        )}
      >
        <Plus className="size-4" aria-hidden="true" />
      </Ariakit.MenuButton>
      <Ariakit.Menu
        portal
        gutter={8}
        unmountOnHide
        data-testid="composer-plus-menu"
        aria-label={localize('com_ui_add')}
        className={cn(
          'z-[70] min-w-[14rem] rounded-xl border border-border-light bg-surface-primary p-1.5',
          'text-text-primary shadow-lg outline-none',
        )}
      >
        <Ariakit.MenuItem
          data-testid="composer-plus-attach"
          disabled={!canAttach || disabled}
          aria-disabled={!canAttach || disabled}
          onClick={() => {
            if (canAttach && !disabled) {
              onAttach();
            }
          }}
          className={itemClasses}
        >
          <Paperclip className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="flex-1">{localize('com_sidepanel_attach_files')}</span>
          {uploadShortcut !== '' && (
            <kbd className="rounded-md bg-surface-tertiary px-1.5 py-0.5 font-sans text-xs text-text-secondary">
              {uploadShortcut}
            </kbd>
          )}
        </Ariakit.MenuItem>
        <Ariakit.MenuItem
          data-testid="composer-plus-tools"
          disabled={disabled}
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) {
              onOpenTools();
            }
          }}
          className={itemClasses}
        >
          <Settings2 className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="flex-1">{localize('com_ui_tools')}</span>
        </Ariakit.MenuItem>
        <Ariakit.MenuItem
          data-testid="composer-plus-prompt-lab"
          disabled={!canPromptLab || disabled}
          aria-disabled={!canPromptLab || disabled}
          onClick={() => {
            if (canPromptLab && !disabled) {
              onPromptLab();
            }
          }}
          className={itemClasses}
        >
          <GitCompare className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="flex-1">{localize('com_ui_prompt_lab')}</span>
        </Ariakit.MenuItem>
        <Ariakit.MenuItem
          data-testid="composer-plus-image-gen"
          disabled={disabled}
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) {
              onImageGen();
            }
          }}
          className={itemClasses}
        >
          <ImagePlus className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="flex-1">{localize('com_ui_image_gen')}</span>
        </Ariakit.MenuItem>
        {onSelectRole != null && (
          <>
            <Ariakit.MenuSeparator className="my-1 h-px bg-border-light" />
            <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
              {localizeOrFallback(localize, 'com_ui_role_mode', 'Role mode')}
            </div>
            {CHAT_FIRST_ROLE_PRESETS.map((preset) => {
              const Icon = getChatFirstIcon(preset.icon);
              const selected = activeRole === preset.id;
              return (
                <Ariakit.MenuItem
                  key={preset.id}
                  data-testid={`composer-plus-role-${preset.id}`}
                  disabled={disabled}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) {
                      onSelectRole(selected ? null : (preset.id as ChatFirstRoleId));
                    }
                  }}
                  className={itemClasses}
                >
                  <Icon className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="flex-1 truncate">
                    {localizeOrFallback(localize, preset.titleKey, preset.fallbackTitle)}
                  </span>
                  {selected && <Check className="size-3.5 text-text-primary" aria-hidden="true" />}
                </Ariakit.MenuItem>
              );
            })}
          </>
        )}
        {quickTools.length > 0 && onSelectQuickTool != null && (
          <>
            <Ariakit.MenuSeparator className="my-1 h-px bg-border-light" />
            <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
              {localizeOrFallback(localize, 'com_ui_quick_tools', 'Quick tools')}
            </div>
            {quickTools.map((tool) => {
              const Icon = getChatFirstIcon(tool.icon);
              const title = localizeOrFallback(localize, tool.titleKey, tool.fallbackTitle);
              return (
                <Ariakit.MenuItem
                  key={tool.id}
                  data-testid={`composer-plus-quick-${tool.id}`}
                  disabled={disabled}
                  aria-disabled={disabled}
                  onClick={() => {
                    if (!disabled) {
                      onSelectQuickTool(tool);
                    }
                  }}
                  className={itemClasses}
                >
                  <Icon className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="flex-1 truncate">{title}</span>
                  <span className="font-mono text-[11px] text-text-tertiary">/{tool.slash}</span>
                </Ariakit.MenuItem>
              );
            })}
          </>
        )}
      </Ariakit.Menu>
    </Ariakit.MenuProvider>
  );
}
