import { useState } from 'react';
import type { TMessage } from 'librechat-data-provider';
import MultiMessage from './MultiMessage';
import { useLocalize } from '~/hooks';

export default function MessagesView({
  messagesTree: _messagesTree,
  conversationId,
}: {
  messagesTree?: TMessage[] | null;
  conversationId: string;
}) {
  const localize = useLocalize();
  const [currentEditId, setCurrentEditId] = useState<number | string | null>(-1);
  return (
    <div className="min-h-0 flex-1 overflow-hidden" data-testid="messages-view">
      <div className="relative h-full overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col px-2 pb-20 text-sm sm:px-4">
          {(_messagesTree && _messagesTree.length === 0) || _messagesTree === null ? (
            <div className="flex w-full items-center justify-center gap-1 rounded-xl border border-border-light bg-surface-primary p-3 text-sm text-text-tertiary">
              {localize('com_ui_nothing_found')}
            </div>
          ) : (
            <div>
              <MultiMessage
                key={conversationId} // avoid internal state mixture
                messagesTree={_messagesTree}
                messageId={conversationId ?? null}
                setCurrentEditId={setCurrentEditId}
                currentEditId={currentEditId ?? null}
              />
            </div>
          )}
          <div className="h-0 w-full flex-shrink-0" />
        </div>
      </div>
    </div>
  );
}
