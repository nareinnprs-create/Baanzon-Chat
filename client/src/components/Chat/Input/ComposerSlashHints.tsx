import { isMacPlatform } from '~/utils/shortcuts';
import useComposerCopy from './composerCopy';
import { useLocalize } from '~/hooks';

const kbdClass =
  'rounded-md border border-border-light bg-surface-secondary px-1.5 py-0.5 font-sans text-[11px] font-medium text-text-secondary';
const NEWLINE_CHORD = 'Shift+Enter';

/**
 * Quiet keyboard hints for the composer: how to send, insert a newline, open
 * prompts with `/` and mention with `@`. Purely informational - it never
 * intercepts or changes the submit path.
 */
export default function ComposerSlashHints({
  visible,
  enterToSend,
}: {
  visible: boolean;
  enterToSend: boolean;
}) {
  const localize = useLocalize();
  const copy = useComposerCopy();

  if (!visible) {
    return null;
  }

  let sendChord = 'Enter';
  if (!enterToSend) {
    sendChord = isMacPlatform ? '⌘+Enter' : 'Ctrl+Enter';
  }

  return (
    <div
      data-testid="composer-slash-hints"
      role="note"
      aria-label={copy('com_ui_composer_quick_actions', 'Quick actions')}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1 text-xs text-text-tertiary"
    >
      <span className="inline-flex items-center gap-1.5">
        <kbd className={kbdClass}>{sendChord}</kbd>
        {localize('com_nav_send_message')}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <kbd className={kbdClass}>{NEWLINE_CHORD}</kbd>
        {copy('com_ui_composer_hint_newline', 'New line')}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <kbd className={kbdClass}>/</kbd>
        {localize('com_shortcut_open_prompts')}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <kbd className={kbdClass}>@</kbd>
        {copy('com_ui_composer_hint_mention', 'Mention')}
      </span>
    </div>
  );
}
