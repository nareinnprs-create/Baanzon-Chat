/**
 * Opaque cursor for newest-first list pagination (B-12). Encodes the sort key
 * tuple `(createdAt, _id)` so a page query can resume after the last row
 * without offset scans past Mongo's skip cost.
 */
export interface DecodedCursor {
  createdAt: Date;
  id: string;
}

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export function encodeCursor(createdAt: Date | string | undefined, id: unknown): string | null {
  if (createdAt == null || id == null) {
    return null;
  }
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return Buffer.from(JSON.stringify({ createdAt: date.toISOString(), id: String(id) })).toString(
    'base64url',
  );
}

export function decodeCursor(cursor: string | undefined | null): DecodedCursor | null {
  if (typeof cursor !== 'string' || cursor.length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (typeof parsed?.createdAt !== 'string' || typeof parsed?.id !== 'string') {
      return null;
    }
    if (!OBJECT_ID_RE.test(parsed.id)) {
      return null;
    }
    const createdAt = new Date(parsed.createdAt);
    if (Number.isNaN(createdAt.getTime())) {
      return null;
    }
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}
