import type {
  MemoriesResponse,
  TUserMemory,
  MemoryArtifact,
  TMemoryMetadataInput,
  TMemorySource,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';

export const MEMORY_SOURCES: readonly TMemorySource[] = ['user', 'agent', 'import', 'system'];
const MAX_MEMORY_EXPIRY_DAYS = 3650;

export type MemoryMetadataDraft = {
  source?: string;
  confidence?: string;
  expiresInDays?: string;
  clearExpiry?: boolean;
  metadataText?: string;
};

export type MemoryMetadataDraftResult =
  | { valid: true; patch: TMemoryMetadataInput }
  | { valid: false; error: string };

export type ParseMemoryMetadataDraftOptions = {
  /** Send explicit null for blank source/confidence/metadata so edits can clear them. */
  clearBlank?: boolean;
};

/** Formats one metadata value for compact display on a memory card. */
export function formatMemoryMetadataValue(value: unknown): string {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function getMemoryMetadataEntries(
  metadata?: Record<string, unknown> | null,
): Array<[string, string]> {
  if (metadata == null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return [];
  }
  return Object.entries(metadata).map(([key, value]) => [key, formatMemoryMetadataValue(value)]);
}

/**
 * Turns the optional dialog fields into the API's metadata patch. By default
 * blank fields are omitted (create); `clearBlank` sends null so edits can clear.
 */
export function parseMemoryMetadataDraft(
  draft: MemoryMetadataDraft,
  options: ParseMemoryMetadataDraftOptions = {},
): MemoryMetadataDraftResult {
  const patch: TMemoryMetadataInput = {};
  const clearBlank = options.clearBlank === true;

  const source = draft.source?.trim() ?? '';
  if (source !== '') {
    if (!MEMORY_SOURCES.includes(source as TMemorySource)) {
      return { valid: false, error: `Source must be one of ${MEMORY_SOURCES.join(', ')}.` };
    }
    patch.source = source as TMemorySource;
  } else if (clearBlank) {
    patch.source = null;
  }

  const confidence = draft.confidence?.trim() ?? '';
  if (confidence !== '') {
    const parsed = Number(confidence);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      return { valid: false, error: 'Confidence must be a number between 0 and 1.' };
    }
    patch.confidence = parsed;
  } else if (clearBlank) {
    patch.confidence = null;
  }

  if (draft.clearExpiry === true) {
    patch.expiresInDays = null;
  } else {
    const expiry = draft.expiresInDays?.trim() ?? '';
    if (expiry !== '') {
      const parsed = Number(expiry);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_MEMORY_EXPIRY_DAYS) {
        return {
          valid: false,
          error: `Expiry must be a positive number of days (max ${MAX_MEMORY_EXPIRY_DAYS}).`,
        };
      }
      patch.expiresInDays = parsed;
    }
  }

  const metadataText = draft.metadataText?.trim() ?? '';
  if (metadataText !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(metadataText);
    } catch {
      return { valid: false, error: 'Metadata must be valid JSON object text.' };
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: 'Metadata must be a JSON object.' };
    }
    patch.metadata = parsed as Record<string, unknown>;
  } else if (clearBlank) {
    patch.metadata = null;
  }

  return { valid: true, patch };
}

type HandleMemoryArtifactParams = {
  memoryArtifact: MemoryArtifact;
  currentData: MemoriesResponse;
};

type MemoryKeyErrorParams = {
  key: string;
  memories?: TUserMemory[];
  agentId?: string;
  originalKey?: string;
};

type MemoryApiError = {
  response?: { data?: { error?: string } };
};

/** Mirrors the `key` validator on the memory schema in `packages/data-schemas`. */
export const MEMORY_KEY_PATTERN = /^[a-z_]+$/;

/** Usage totals track the shared personal pool only; agent-partition
 *  writes never affect the personal usage badge. */
const isPersonal = (agentId?: string) => agentId == null;

const samePartition = (memory: TUserMemory, agentId?: string) =>
  (memory.agentId ?? undefined) === (agentId ?? undefined);

/**
 * Validates a memory key the same way the server does, plus a partition-aware
 * duplicate check so the conflict surfaces before the request is sent.
 * @returns the localization key of the failure, or null when the key is valid
 */
export function getMemoryKeyError({
  key,
  memories,
  agentId,
  originalKey,
}: MemoryKeyErrorParams): TranslationKeys | null {
  const trimmed = key.trim();

  if (!trimmed) {
    return 'com_ui_field_required';
  }

  if (!MEMORY_KEY_PATTERN.test(trimmed)) {
    return 'com_ui_memory_key_validation';
  }

  if (trimmed === originalKey) {
    return null;
  }

  const isTaken = memories?.some(
    (memory) => memory.key === trimmed && samePartition(memory, agentId),
  );

  return isTaken === true ? 'com_ui_memory_key_exists' : null;
}

/**
 * @returns the localization key of the failure, or null when the value is valid
 */
export function getMemoryValueError(value: string): TranslationKeys | null {
  return value.trim() ? null : 'com_ui_field_required';
}

export function getMemoryApiErrorMessage(error: Error, fallback: string): string {
  if (!('response' in error)) {
    return fallback;
  }

  const message = (error as Error & MemoryApiError).response?.data?.error;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

/**
 * Pure function to handle memory artifact updates
 * @param params - Object containing memoryArtifact and currentData
 * @returns Updated MemoriesResponse or undefined if no update needed
 */
export function handleMemoryArtifact({
  memoryArtifact,
  currentData,
}: HandleMemoryArtifactParams): MemoriesResponse | undefined {
  const { type, key, value, tokenCount = 0, agentId } = memoryArtifact;

  if (type === 'update' && !value) {
    return undefined;
  }

  const memories = currentData.memories;
  const existingIndex = memories.findIndex((m) => m.key === key && samePartition(m, agentId));

  if (type === 'delete') {
    if (existingIndex === -1) {
      return undefined;
    }

    const deletedMemory = memories[existingIndex];
    const newMemories = [...memories];
    newMemories.splice(existingIndex, 1);

    const totalTokens = isPersonal(agentId)
      ? currentData.totalTokens - (deletedMemory.tokenCount || 0)
      : currentData.totalTokens;
    const usagePercentage = currentData.tokenLimit
      ? Math.min(100, Math.round((totalTokens / currentData.tokenLimit) * 100))
      : null;

    return {
      ...currentData,
      memories: newMemories,
      totalTokens,
      usagePercentage,
    };
  }

  if (type === 'update') {
    const timestamp = new Date().toISOString();
    let totalTokens = currentData.totalTokens;
    let newMemories: TUserMemory[];
    const updatedMemory: TUserMemory = {
      key,
      value: value!,
      tokenCount,
      updated_at: timestamp,
      ...(agentId != null ? { agentId } : {}),
    };

    if (existingIndex >= 0) {
      const oldTokenCount = memories[existingIndex].tokenCount || 0;
      if (isPersonal(agentId)) {
        totalTokens = totalTokens - oldTokenCount + tokenCount;
      }

      newMemories = [...memories];
      newMemories[existingIndex] = {
        ...updatedMemory,
        agentName: memories[existingIndex].agentName,
      };
    } else {
      if (isPersonal(agentId)) {
        totalTokens = totalTokens + tokenCount;
      }
      newMemories = [...memories, updatedMemory];
    }

    const usagePercentage = currentData.tokenLimit
      ? Math.min(100, Math.round((totalTokens / currentData.tokenLimit) * 100))
      : null;

    return {
      ...currentData,
      memories: newMemories,
      totalTokens,
      usagePercentage,
    };
  }

  return undefined;
}
