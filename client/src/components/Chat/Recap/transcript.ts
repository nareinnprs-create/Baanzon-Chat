import type { TMessage } from 'librechat-data-provider';
import { ROOT_KEY, buildThreadIndex, resolveThreadRows } from '~/utils/thread';

export const RECAP_MAX_TRANSCRIPT_LENGTH = 30000;

function readText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value != null && typeof value === 'object' && 'value' in value) {
    const text = (value as { value?: unknown }).value;
    return typeof text === 'string' ? text : '';
  }
  return '';
}

/** Mirrors HoverButtons' extractMessageContent: content parts first, then message.text. */
export function extractRecapMessageText(message: TMessage): string {
  const content = message.content as unknown;
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    const text = content
      .map((part) => {
        if (part == null) {
          return '';
        }
        if (typeof part === 'string') {
          return part;
        }
        if (typeof part !== 'object') {
          return '';
        }
        if ('text' in part) {
          return readText((part as { text?: unknown }).text);
        }
        if ('think' in part) {
          return readText((part as { think?: unknown }).think);
        }
        return '';
      })
      .join('');
    if (text.length > 0) {
      return text;
    }
  }
  return typeof message.text === 'string' ? message.text : '';
}

function isUserOrAssistant(message: TMessage): boolean {
  const sender = typeof message.sender === 'string' ? message.sender.trim().toLowerCase() : '';
  if (sender === 'system' || sender === 'tool') {
    return false;
  }
  const role = (message as { role?: unknown }).role;
  if (typeof role === 'string') {
    const normalized = role.trim().toLowerCase();
    if (normalized === 'system' || normalized === 'tool') {
      return false;
    }
  }
  return typeof message.isCreatedByUser === 'boolean';
}

/** Parent keys whose sibling selection can change the active branch. */
export function getRecapBranchKeys(
  messages: TMessage[] | null | undefined,
  rootKey: string,
): string[] {
  if (!messages?.length) {
    return [];
  }
  const index = buildThreadIndex(messages);
  return index.branchParentKeys.map((key) => (key === ROOT_KEY ? rootKey : key));
}

/**
 * Active-branch transcript, oldest first, user/assistant only, capped under
 * the route's 32k limit. `rootKey` is the root sibling-selection key (the
 * conversation id), matching useThreadRows.
 */
export function buildRecapTranscript(
  messages: TMessage[] | null | undefined,
  rootKey: string,
  getSiblingIndex: (parentKey: string) => number = () => 0,
): string {
  if (!messages?.length) {
    return '';
  }
  const index = buildThreadIndex(messages);
  const rows = resolveThreadRows(index, rootKey, getSiblingIndex, null);
  const lines: string[] = [];
  for (const row of rows) {
    const message = row.source;
    if (!isUserOrAssistant(message)) {
      continue;
    }
    const text = extractRecapMessageText(message).trim();
    if (text.length === 0) {
      continue;
    }
    lines.push(`${message.isCreatedByUser ? 'User' : 'Assistant'}: ${text}`);
  }
  return lines.join('\n').slice(-RECAP_MAX_TRANSCRIPT_LENGTH);
}
