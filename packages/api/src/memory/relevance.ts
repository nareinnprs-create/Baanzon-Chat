import type { MemorySource } from '@librechat/data-schemas';

/**
 * Deterministic memory relevance and expiry helpers. No embeddings, no clock
 * reads beyond the injected `now`, so callers (and tests) get identical order
 * and scores for the same inputs.
 */
export interface MemoryRelevanceRecord {
  key: string;
  value: string;
  updated_at?: Date | string | null;
  expiresAt?: Date | string | null;
  confidence?: number | null;
  source?: MemorySource | string;
}

export interface MemoryMetadataPatch {
  /** null clears the stored field; undefined leaves it unchanged. */
  source?: MemorySource | null;
  confidence?: number | null;
  metadata?: Record<string, unknown> | null;
}

export type MemoryMetadataParseResult =
  | { valid: true; patch: MemoryMetadataPatch }
  | { valid: false; error: string };

const MEMORY_SOURCES: readonly MemorySource[] = ['user', 'agent', 'import', 'system'];
const MAX_METADATA_BYTES = 4096;
const FORBIDDEN_METADATA_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DAY_MS = 86_400_000;
const EXPIRING_WINDOW_DAYS = 7;
const DEFAULT_CONFIDENCE = 0.8;
const RECENCY_HALF_LIFE_DAYS = 30;

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (value == null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A memory is live while it has no valid expiry or that expiry is in the future. */
export function isMemoryActive(
  memory: Pick<MemoryRelevanceRecord, 'expiresAt'>,
  now: Date = new Date(),
): boolean {
  const expiry = toValidDate(memory.expiresAt);
  return expiry == null || expiry.getTime() > now.getTime();
}

/** Whole days until expiry (rounded up), or null when the memory never expires. */
export function daysUntilExpiry(
  memory: Pick<MemoryRelevanceRecord, 'expiresAt'>,
  now: Date = new Date(),
): number | null {
  const expiry = toValidDate(memory.expiresAt);
  if (expiry == null) {
    return null;
  }
  const days = Math.ceil((expiry.getTime() - now.getTime()) / DAY_MS);
  return days === 0 ? 0 : days;
}

function tokenize(text: string): string[] {
  const seen = new Set<string>();
  for (const token of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (token.length >= 2) {
      seen.add(token);
    }
  }
  return [...seen];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Scores one memory against a free-text query:
 * key match (3) > value match (1) per query token, scaled by confidence and a
 * 30-day recency half-life, with a small penalty inside the last 7 days before
 * expiry. Inactive memories and non-matches score 0.
 */
export function scoreMemoryRelevance(
  memory: MemoryRelevanceRecord,
  query: string,
  now: Date = new Date(),
): number {
  if (!isMemoryActive(memory, now)) {
    return 0;
  }
  const tokens = tokenize(query ?? '');
  if (tokens.length === 0) {
    return 0;
  }
  const key = String(memory.key ?? '').toLowerCase();
  const value = String(memory.value ?? '').toLowerCase();
  let matchScore = 0;
  for (const token of tokens) {
    if (key.includes(token)) {
      matchScore += 3;
    } else if (value.includes(token)) {
      matchScore += 1;
    }
  }
  if (matchScore === 0) {
    return 0;
  }

  const confidence =
    typeof memory.confidence === 'number' && Number.isFinite(memory.confidence)
      ? clamp01(memory.confidence)
      : DEFAULT_CONFIDENCE;
  const confidenceFactor = 0.5 + 0.5 * confidence;

  const updatedAt = toValidDate(memory.updated_at);
  let recencyBonus = 0;
  if (updatedAt != null) {
    const ageDays = Math.max(0, (now.getTime() - updatedAt.getTime()) / DAY_MS);
    recencyBonus = 0.5 * Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);
  }

  const expiry = toValidDate(memory.expiresAt);
  let expiryFactor = 1;
  if (expiry != null) {
    const remainingDays = (expiry.getTime() - now.getTime()) / DAY_MS;
    if (remainingDays <= EXPIRING_WINDOW_DAYS) {
      expiryFactor = 0.85;
    }
  }

  return Number(((matchScore + recencyBonus) * confidenceFactor * expiryFactor).toFixed(4));
}

/**
 * Filters live memories to query matches and orders by relevance descending,
 * then freshest `updated_at`, then key — deterministic for equal scores.
 */
export function rankMemoriesForQuery<T extends MemoryRelevanceRecord>(
  memories: readonly T[],
  query: string,
  now: Date = new Date(),
): T[] {
  const scored = memories
    .map((memory, index) => ({
      memory,
      index,
      score: scoreMemoryRelevance(memory, query, now),
    }))
    .filter((entry) => entry.score > 0);

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    const aUpdated = toValidDate(a.memory.updated_at)?.getTime() ?? 0;
    const bUpdated = toValidDate(b.memory.updated_at)?.getTime() ?? 0;
    if (bUpdated !== aUpdated) {
      return bUpdated - aUpdated;
    }
    const keyDiff = String(a.memory.key ?? '').localeCompare(String(b.memory.key ?? ''));
    if (keyDiff !== 0) {
      return keyDiff;
    }
    return a.index - b.index;
  });

  return scored.map((entry) => entry.memory);
}

/** Live memories expiring within `withinDays` (inclusive), soonest first. */
export function findExpiringMemories<T extends MemoryRelevanceRecord>(
  memories: readonly T[],
  withinDays: number = EXPIRING_WINDOW_DAYS,
  now: Date = new Date(),
): T[] {
  const windowMs = Math.max(0, withinDays) * DAY_MS;
  return memories
    .filter((memory) => {
      const expiry = toValidDate(memory.expiresAt);
      if (expiry == null) {
        return false;
      }
      const delta = expiry.getTime() - now.getTime();
      return delta > 0 && delta <= windowMs;
    })
    .map((memory, index) => ({ memory, index }))
    .sort((a, b) => {
      const aExpiry = toValidDate(a.memory.expiresAt)?.getTime() ?? 0;
      const bExpiry = toValidDate(b.memory.expiresAt)?.getTime() ?? 0;
      return aExpiry - bExpiry || a.index - b.index;
    })
    .map((entry) => entry.memory);
}

function hasForbiddenKey(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(hasForbiddenKey);
  }
  if (value != null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_METADATA_KEYS.has(key) || hasForbiddenKey(nested)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Validates the optional `source`, `confidence` and `metadata` fields on a
 * memory write. Absent fields stay absent; `null` (or an empty source string /
 * empty metadata object) clears the stored field.
 */
export function normalizeMemoryMetadataInput(input: unknown): MemoryMetadataParseResult {
  const body = (input != null && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const patch: MemoryMetadataPatch = {};

  if (body.source !== undefined) {
    if (body.source === null || body.source === '') {
      patch.source = null;
    } else if (
      typeof body.source !== 'string' ||
      !MEMORY_SOURCES.includes(body.source as MemorySource)
    ) {
      return {
        valid: false,
        error: `source must be one of ${MEMORY_SOURCES.join(', ')}.`,
      };
    } else {
      patch.source = body.source as MemorySource;
    }
  }

  if (body.confidence !== undefined) {
    if (body.confidence === null) {
      patch.confidence = null;
    } else if (
      typeof body.confidence !== 'number' ||
      !Number.isFinite(body.confidence) ||
      body.confidence < 0 ||
      body.confidence > 1
    ) {
      return { valid: false, error: 'confidence must be a number between 0 and 1.' };
    } else {
      patch.confidence = body.confidence;
    }
  }

  if (body.metadata !== undefined) {
    if (body.metadata === null) {
      patch.metadata = null;
    } else {
      if (typeof body.metadata !== 'object' || Array.isArray(body.metadata)) {
        return { valid: false, error: 'metadata must be a plain object.' };
      }
      const entries = Object.keys(body.metadata as Record<string, unknown>).length;
      if (entries === 0) {
        patch.metadata = null;
      } else {
        if (hasForbiddenKey(body.metadata)) {
          return { valid: false, error: 'metadata contains a reserved key.' };
        }
        let serialized: string;
        try {
          serialized = JSON.stringify(body.metadata);
        } catch {
          return { valid: false, error: 'metadata must be JSON-serializable.' };
        }
        if (serialized.length > MAX_METADATA_BYTES) {
          return { valid: false, error: `metadata must be at most ${MAX_METADATA_BYTES} bytes.` };
        }
        patch.metadata = body.metadata as Record<string, unknown>;
      }
    }
  }

  return { valid: true, patch };
}
