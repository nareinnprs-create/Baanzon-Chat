export class CommerceError extends Error {
  status: number;
  details?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommerceError';
    this.status = status;
    this.details = details;
  }
}

export interface IndiaStoreRecord {
  id: string;
  user?: string;
  kind?: string;
  data: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface IndiaStore {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaStoreRecord>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: { limit?: number; filter?: Record<string, unknown>; sort?: 'asc' | 'desc' },
  ): Promise<IndiaStoreRecord[]>;
  getIndiaRecord(userId: string, kind: string, id: string): Promise<IndiaStoreRecord | null>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaStoreRecord | null>;
  /**
   * Optional compare-and-set update: only patches the record when every
   * `expected` data field still matches. Used for idempotent refunds and
   * payment status transitions when the backing store supports it.
   */
  updateIndiaRecordIf?(
    userId: string,
    kind: string,
    id: string,
    expected: Record<string, unknown>,
    patch: Record<string, unknown>,
  ): Promise<IndiaStoreRecord | null>;
  deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean>;
}

export function hydrateRecord<T extends object>(
  record: IndiaStoreRecord,
): T & { id: string; createdAt?: string; updatedAt?: string } {
  return {
    ...(record.data as T),
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function requireString(
  value: unknown,
  label: string,
  { maxLength = 500, minLength = 1 }: { maxLength?: number; minLength?: number } = {},
): string {
  if (typeof value !== 'string') {
    throw new CommerceError(400, `${label} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    throw new CommerceError(400, `${label} is required`);
  }
  if (trimmed.length > maxLength) {
    throw new CommerceError(400, `${label} must be at most ${maxLength} characters`);
  }
  return trimmed;
}
