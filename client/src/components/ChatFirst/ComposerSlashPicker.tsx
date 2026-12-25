import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { getChatFirstSlashCommands } from 'librechat-data-provider';
import type { ChatFirstToolId } from 'librechat-data-provider';
import { localizeOrFallback } from './utils';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface ComposerSlashCommandOption {
  command: string;
  toolId: ChatFirstToolId;
  description: string;
}

export interface ComposerSlashPickerProps {
  value: string;
  onSelect: (command: string) => void;
  onClose?: () => void;
  listboxId?: string;
  className?: string;
}

export interface ComposerSlashPickerHandle {
  /** Returns true when the key was consumed by the picker. */
  handleKeyDown: (event: { key: string; preventDefault: () => void }) => boolean;
}

export const SLASH_PICKER_LISTBOX_ID = 'composer-slash-picker-listbox';

/**
 * Returns the text typed after `/` while the composer holds only a slash
 * command token (no newline, no whitespace yet), otherwise `null`. Once the
 * user types a space and arguments, the picker hides.
 */
export function getComposerSlashQuery(value: string | null | undefined): string | null {
  const raw = value ?? '';
  if (/[\r\n]/.test(raw)) {
    return null;
  }
  const leadingTrimmed = raw.replace(/^\s+/, '');
  if (!leadingTrimmed.startsWith('/')) {
    return null;
  }
  if (/\s/.test(leadingTrimmed)) {
    return null;
  }
  return leadingTrimmed.slice(1).toLowerCase();
}

/** Filters the catalog by command prefix/contains first, then description matches. */
export function filterComposerSlashCommands(
  value: string | null | undefined,
): ComposerSlashCommandOption[] {
  const query = getComposerSlashQuery(value);
  if (query == null) {
    return [];
  }
  const commands = getChatFirstSlashCommands();
  if (!query) {
    return commands;
  }
  const prefix: ComposerSlashCommandOption[] = [];
  const contains: ComposerSlashCommandOption[] = [];
  const described: ComposerSlashCommandOption[] = [];
  for (const option of commands) {
    const command = option.command.toLowerCase();
    if (command.startsWith(query)) {
      prefix.push(option);
    } else if (command.includes(query)) {
      contains.push(option);
    } else if (option.description.toLowerCase().includes(query)) {
      described.push(option);
    }
  }
  return [...prefix, ...contains, ...described];
}

/**
 * Composer slash-command picker: a listbox filtered by the `/` token in the
 * composer. ChatForm forwards textarea keys through the imperative handle and
 * inserts `/<command> ` on selection.
 */
const ComposerSlashPicker = forwardRef<ComposerSlashPickerHandle, ComposerSlashPickerProps>(
  function ComposerSlashPicker(
    { value, onSelect, onClose, listboxId = SLASH_PICKER_LISTBOX_ID, className },
    ref,
  ) {
    const localize = useLocalize();
    const options = useMemo(() => filterComposerSlashCommands(value), [value]);
    const [activeIndex, setActiveIndex] = useState(0);

    useEffect(() => {
      setActiveIndex(0);
    }, [value]);

    useEffect(() => {
      if (activeIndex >= options.length) {
        setActiveIndex(options.length > 0 ? options.length - 1 : 0);
      }
    }, [activeIndex, options.length]);

    const activeCommand = options[activeIndex]?.command;
    useEffect(() => {
      if (!activeCommand) {
        return;
      }
      const element = document.getElementById(`${listboxId}-option-${activeCommand}`);
      if (element && typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ block: 'nearest' });
      }
    }, [activeCommand, listboxId]);

    const handleKeyDown = useCallback(
      (event: { key: string; preventDefault: () => void }): boolean => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose?.();
          return true;
        }
        if (options.length === 0) {
          return false;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % options.length);
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setActiveIndex((index) => (index - 1 + options.length) % options.length);
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const option = options[activeIndex] ?? options[0];
          if (option) {
            onSelect(option.command);
          }
          return true;
        }
        return false;
      },
      [activeIndex, onClose, onSelect, options],
    );

    useImperativeHandle(ref, () => ({ handleKeyDown }), [handleKeyDown]);

    if (getComposerSlashQuery(value) == null) {
      return null;
    }

    const label = localizeOrFallback(localize, 'com_ui_slash_commands', 'Slash commands');

    return (
      <div
        className={cn(
          'overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-lg',
          className,
        )}
      >
        <div
          id={listboxId}
          role="listbox"
          aria-label={label}
          data-testid="composer-slash-picker"
          onKeyDown={(event) => {
            handleKeyDown(event);
          }}
          className="max-h-64 overflow-y-auto p-1"
        >
          {options.map((option, index) => (
            <button
              key={option.command}
              id={`${listboxId}-option-${option.command}`}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              data-testid={`composer-slash-option-${option.command}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => onSelect(option.command)}
              className={cn(
                'flex w-full items-baseline justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                index === activeIndex
                  ? 'bg-surface-hover text-text-primary'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <span className="font-mono text-xs font-semibold text-text-primary">
                /{option.command}
              </span>
              <span className="truncate text-xs text-text-tertiary">{option.description}</span>
            </button>
          ))}
        </div>
      </div>
    );
  },
);

export default ComposerSlashPicker;
