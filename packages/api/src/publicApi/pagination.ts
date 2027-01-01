export function decodeRequestCursor(value: unknown): string | undefined | null {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      id?: unknown;
    };
    return typeof parsed.id === 'string' && parsed.id.length > 0 ? parsed.id : null;
  } catch {
    return null;
  }
}

export function encodeRequestCursor(id: string | undefined): string | null {
  if (!id) {
    return null;
  }
  return Buffer.from(JSON.stringify({ id }), 'utf8').toString('base64url');
}

/** Applies the opaque cursor by resuming after the matching record id. */
export function applyRecordCursor<T extends { _id?: unknown }>(
  records: T[],
  cursorId: string | undefined,
): T[] {
  if (!cursorId) {
    return records;
  }
  const index = records.findIndex(
    (record) => record._id != null && String(record._id) === cursorId,
  );
  return index < 0 ? records : records.slice(index + 1);
}
