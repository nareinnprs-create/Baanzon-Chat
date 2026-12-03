/**
 * Telemetry retention: 90 days hot, then one year cold, then hard delete.
 *
 * Two tiers, not a TTL index, because Mongo cannot express "move it, keep it a
 * year, then delete". A TTL would either delete at 90 days (losing the cold
 * tier) or keep everything for a year (breaking the hot promise).
 *
 * Both phases are batched and resumable: a run that dies part-way leaves the
 * data consistent, and the next run continues from where the age boundary now
 * sits.
 */
export interface TelemetryRetentionDeps {
  /** Copies up to `limit` events older than `before` into cold storage and removes them from hot. Returns how many moved. */
  archiveHot: (before: Date, limit: number) => Promise<number>;
  /** Deletes up to `limit` cold events older than `before`. Returns how many went. */
  purgeCold: (before: Date, limit: number) => Promise<number>;
  /** Hot tier age in days. */
  hotDays: number;
  /** Total age in days before hard delete. Must exceed `hotDays`. */
  coldDays: number;
  batchSize?: number;
  now?: () => Date;
  onError?: (error: unknown) => void;
}

export interface RetentionResult {
  hotCutoff: string;
  coldCutoff: string;
  archived: number;
  purged: number;
  /** True when a batch was full, so more work remains for the next run. */
  moreWork: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BATCH = 500;

export function createTelemetryRetention(deps: TelemetryRetentionDeps) {
  const batchSize = deps.batchSize ?? DEFAULT_BATCH;
  const now = deps.now ?? (() => new Date());

  if (!(deps.coldDays > deps.hotDays)) {
    throw new Error('telemetry retention: coldDays must exceed hotDays');
  }

  async function run(): Promise<RetentionResult> {
    const at = now();
    const hotCutoff = new Date(at.getTime() - deps.hotDays * DAY_MS);
    const coldCutoff = new Date(at.getTime() - deps.coldDays * DAY_MS);

    let archived = 0;
    let purged = 0;
    let moreWork = false;

    try {
      for (;;) {
        const moved = await deps.archiveHot(hotCutoff, batchSize);
        archived += moved;
        if (moved < batchSize) {
          break;
        }
        moreWork = true;
      }
    } catch (error) {
      deps.onError?.(error);
    }

    try {
      for (;;) {
        const removed = await deps.purgeCold(coldCutoff, batchSize);
        purged += removed;
        if (removed < batchSize) {
          break;
        }
        moreWork = true;
      }
    } catch (error) {
      deps.onError?.(error);
    }

    return {
      hotCutoff: hotCutoff.toISOString(),
      coldCutoff: coldCutoff.toISOString(),
      archived,
      purged,
      moreWork,
    };
  }

  return { run };
}
