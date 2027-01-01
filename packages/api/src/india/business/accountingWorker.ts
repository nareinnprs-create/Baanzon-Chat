import type { AccountingSyncAdapter } from './accounting';
import type { InvoiceData } from './billing';
import {
  AccountingSyncError,
  createAccountingSyncAdapter,
  resolveAccountingSyncConfig,
  syncInvoiceWithRetry,
} from './accounting';

export const ACCOUNTING_SYNC_JOB_KIND = 'india_accounting_sync_job';
export const ACCOUNTING_SYNC_DLQ_KIND = 'india_accounting_sync_dlq';
export const INVOICE_KIND = 'india_invoice';

export interface AccountingJobCollection {
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;
  updateOne(filter: Record<string, unknown>, update: Record<string, unknown>): Promise<unknown>;
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
}

export interface AccountingSyncDrainOptions {
  collection: AccountingJobCollection;
  adapter?: Pick<AccountingSyncAdapter, 'provider' | 'configured' | 'syncInvoice'>;
  env?: NodeJS.ProcessEnv;
  ownerId?: string;
  leaseMs?: number;
  maxJobs?: number;
  now?: () => Date;
  parseId?: (id: string) => unknown;
  logger?: { warn?: (...args: unknown[]) => void; error?: (...args: unknown[]) => void };
}

export interface AccountingSyncDrainSummary {
  skipped?: 'not_configured' | 'no_collection';
  claimed: number;
  synced: number;
  deadLettered: number;
}

/**
 * Atomically claims queued accounting-sync jobs (or processing jobs whose
 * lease expired) and pushes the invoice to Tally/Zoho. Lease-based claims make
 * concurrent replicas safe; a crashed worker's job becomes claimable again
 * after `leaseMs`. Dead letters are written to both the job row and the DLQ
 * collection so operators can inspect/retry them.
 */
export async function drainAccountingSyncJobs(
  options: AccountingSyncDrainOptions,
): Promise<AccountingSyncDrainSummary> {
  const env = options.env ?? process.env;
  const logger = options.logger;
  const summary: AccountingSyncDrainSummary = { claimed: 0, synced: 0, deadLettered: 0 };
  const config = resolveAccountingSyncConfig(env);
  const adapter =
    options.adapter ?? (config.configured ? createAccountingSyncAdapter({ env }) : undefined);
  if (!adapter || adapter.configured === false) {
    return { ...summary, skipped: 'not_configured' };
  }
  const collection = options.collection;
  if (!collection) {
    return { ...summary, skipped: 'no_collection' };
  }

  const now = options.now ?? (() => new Date());
  const ownerId = options.ownerId ?? `worker-${process.pid}`;
  const leaseMs = Math.max(1000, Math.floor(options.leaseMs ?? 60_000));
  const maxJobs = Math.max(1, Math.min(100, Math.floor(options.maxJobs ?? 10)));
  const parseId = options.parseId ?? ((id: string) => id);
  const maxAttempts = Number(env.ACCOUNTING_SYNC_MAX_ATTEMPTS);
  const baseDelayMs = Number(env.ACCOUNTING_SYNC_RETRY_DELAY_MS);

  for (let i = 0; i < maxJobs; i += 1) {
    const startedAt = now();
    const startedIso = startedAt.toISOString();
    const leaseUntil = new Date(startedAt.getTime() + leaseMs);
    let job: Record<string, unknown> | null;
    try {
      job = await collection.findOneAndUpdate(
        {
          kind: ACCOUNTING_SYNC_JOB_KIND,
          $or: [
            { 'data.state': 'queued' },
            { 'data.state': 'processing', 'data.leaseUntil': { $lte: startedAt } },
          ],
        },
        {
          $set: {
            'data.state': 'processing',
            'data.leaseOwner': ownerId,
            'data.leaseUntil': leaseUntil,
            'data.updatedAt': startedIso,
          },
        },
        { sort: { createdAt: 1, _id: 1 }, returnDocument: 'after' },
      );
    } catch (error) {
      logger?.warn?.('[accounting-worker] claim failed', error);
      break;
    }
    if (!job) break;
    summary.claimed += 1;

    const data = (job.data as Record<string, unknown> | undefined) ?? {};
    const jobId = String(job._id ?? '');
    const invoice = data.invoice as InvoiceData | undefined;
    const invoiceId = typeof data.invoiceId === 'string' ? data.invoiceId : '';
    const invoiceNumber = typeof data.invoiceNumber === 'string' ? data.invoiceNumber : '';

    const deadLetter = async (error: AccountingSyncError, attempts: number) => {
      const deadAt = now().toISOString();
      await collection
        .updateOne(
          { _id: job!._id },
          {
            $set: {
              'data.state': 'dead_letter',
              'data.attempts': attempts,
              'data.error': {
                code: error.code,
                status: error.status,
                message: error.message,
              },
              'data.deadLetteredAt': deadAt,
              'data.updatedAt': deadAt,
            },
            $unset: { 'data.leaseUntil': '', 'data.leaseOwner': '' },
          },
        )
        .catch(() => undefined);
      await collection
        .insertOne({
          user: job!.user,
          kind: ACCOUNTING_SYNC_DLQ_KIND,
          data: {
            jobId,
            invoiceId,
            invoiceNumber,
            provider: adapter.provider,
            code: error.code,
            status: error.status,
            attempts,
            message: error.message,
            deadLetteredAt: deadAt,
          },
          createdAt: new Date(deadAt),
          updatedAt: new Date(deadAt),
        })
        .catch(() => undefined);
      summary.deadLettered += 1;
    };

    if (!invoice || !invoiceId) {
      await deadLetter(
        new AccountingSyncError(
          422,
          'accounting_sync_invalid_job',
          'Queued job is missing invoice data',
        ),
        1,
      );
      continue;
    }

    try {
      const result = await syncInvoiceWithRetry(adapter, invoice, {
        maxAttempts: Number.isFinite(maxAttempts) && maxAttempts > 0 ? maxAttempts : undefined,
        baseDelayMs: Number.isFinite(baseDelayMs) && baseDelayMs >= 0 ? baseDelayMs : undefined,
      });
      const syncedAt = now().toISOString();
      await collection.updateOne(
        { _id: job._id },
        {
          $set: {
            'data.state': 'synced',
            'data.attempts': result.attempts,
            'data.reference': result.reference,
            'data.syncedAt': syncedAt,
            'data.updatedAt': syncedAt,
          },
          $unset: { 'data.leaseUntil': '', 'data.leaseOwner': '' },
        },
      );
      let parsedInvoiceId: unknown;
      try {
        parsedInvoiceId = parseId(invoiceId);
      } catch {
        parsedInvoiceId = invoiceId;
      }
      await collection
        .updateOne(
          { _id: parsedInvoiceId, user: job.user, kind: INVOICE_KIND },
          {
            $set: {
              'data.accountingSync': {
                provider: adapter.provider,
                reference: result.reference,
                status: 'synced',
                syncedAt,
                jobId,
              },
            },
          },
        )
        .catch(() => undefined);
      summary.synced += 1;
    } catch (error) {
      const syncError =
        error instanceof AccountingSyncError
          ? error
          : new AccountingSyncError(502, 'accounting_sync_failed', 'Accounting sync failed');
      await deadLetter(syncError, syncError.attempts ?? 1);
    }
  }
  return summary;
}
