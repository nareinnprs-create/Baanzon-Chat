export interface BatchOutcome<T> {
  produced: T[];
  failed: number;
  firstError?: Error;
}

/**
 * Runs one request per variation and keeps whatever succeeded. A batch where
 * three of four images rendered is a usable result, not an error - only the
 * count of failures is surfaced, because the user can regenerate those.
 */
export async function runVariations<T>(
  count: number,
  request: () => Promise<T>,
): Promise<BatchOutcome<T>> {
  const settled = await Promise.allSettled(Array.from({ length: count }, () => request()));
  const produced: T[] = [];
  let failed = 0;
  let firstError: Error | undefined;

  for (const entry of settled) {
    if (entry.status === 'fulfilled') {
      produced.push(entry.value);
    } else {
      failed += 1;
      firstError ??= entry.reason instanceof Error ? entry.reason : new Error(String(entry.reason));
    }
  }

  return { produced, failed, firstError };
}
