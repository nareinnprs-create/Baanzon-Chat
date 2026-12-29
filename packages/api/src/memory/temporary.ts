/**
 * Temporary-chat memory exclusion.
 *
 * Memory preferences live in the generic `IndiaRecord` store under the
 * `memory_preferences` kind (same row the REST memory routes read/write).
 * Agent injection and tool execution receive the lookup function by injection
 * so this package keeps no data-schemas import. Preference lookup failures fail
 * closed: a temporary chat is excluded unless the preference explicitly says
 * otherwise.
 */

export const MEMORY_PREFERENCES_KIND = 'memory_preferences';

export interface MemoryPreferences {
  excludeTemporaryChats: boolean;
}

export interface MemoryPreferenceRecord {
  id?: string;
  data?: Record<string, unknown>;
}

export type ListMemoryPreferenceRecords = (
  userId: string,
  kind: string,
  options?: { limit?: number; sort?: 'asc' | 'desc' },
) => Promise<MemoryPreferenceRecord[] | null | undefined>;

const DEFAULT_PREFERENCES: MemoryPreferences = { excludeTemporaryChats: true };

function isTruthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * Reads the temporary-chat flag from the request or its resolved conversation.
 * Matches the precedence used when persisting retention state for agent turns.
 */
export function isTemporaryChatRequest(req: unknown): boolean {
  if (req == null || typeof req !== 'object') {
    return false;
  }
  const source = req as {
    _agentEventBindingRetention?: { isTemporary?: unknown };
    resolvedConversation?: { isTemporary?: unknown };
    body?: { isTemporary?: unknown; temporary?: unknown };
    query?: { isTemporary?: unknown; temporary?: unknown };
  };
  const value =
    source._agentEventBindingRetention?.isTemporary ??
    source.resolvedConversation?.isTemporary ??
    source.body?.isTemporary ??
    source.body?.temporary ??
    source.query?.isTemporary ??
    source.query?.temporary;
  return isTruthyFlag(value);
}

export async function readMemoryPreferences(
  userId: string,
  listIndiaRecords?: ListMemoryPreferenceRecords,
): Promise<MemoryPreferences> {
  if (!userId || typeof listIndiaRecords !== 'function') {
    return { ...DEFAULT_PREFERENCES };
  }
  try {
    const rows = await listIndiaRecords(userId, MEMORY_PREFERENCES_KIND, {
      limit: 1,
      sort: 'desc',
    });
    const data = Array.isArray(rows) ? rows[0]?.data : undefined;
    return {
      excludeTemporaryChats:
        typeof data?.excludeTemporaryChats === 'boolean' ? data.excludeTemporaryChats : true,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/**
 * True when this request is a temporary chat and the user has not opted out of
 * temporary-chat memory exclusion. Lookup failure or a missing lookup keeps the
 * exclusion on (fail closed).
 */
export async function shouldExcludeTemporaryChatMemories(params: {
  req: unknown;
  userId: string;
  listIndiaRecords?: ListMemoryPreferenceRecords;
}): Promise<boolean> {
  if (!isTemporaryChatRequest(params.req)) {
    return false;
  }
  const prefs = await readMemoryPreferences(params.userId, params.listIndiaRecords);
  return prefs.excludeTemporaryChats !== false;
}
