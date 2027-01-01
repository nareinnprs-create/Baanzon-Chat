import type { InvoiceData } from './billing';
import {
  ACCOUNTING_SYNC_DLQ_KIND,
  ACCOUNTING_SYNC_JOB_KIND,
  drainAccountingSyncJobs,
  type AccountingJobCollection,
} from './accountingWorker';
import { AccountingSyncError } from './accounting';

function invoice(overrides: Partial<InvoiceData> = {}): InvoiceData {
  return {
    docType: 'invoice',
    invoiceNumber: 'INV-202612-0001',
    date: '2026-12-27',
    dueDate: '2027-01-11',
    customerName: 'Ravi',
    lineItems: [],
    subtotal: 1000,
    cgst: 90,
    sgst: 90,
    igst: 0,
    totalGst: 180,
    grandTotal: 1180,
    status: 'sent',
    amountPaid: 0,
    balanceDue: 1180,
    payments: [],
    ...overrides,
  } as InvoiceData;
}

type FakeDoc = Record<string, unknown>;

function dataOf(doc: FakeDoc): Record<string, unknown> {
  return doc.data as Record<string, unknown>;
}

function makeCollection(jobs: FakeDoc[]) {
  const docs = [...jobs];
  const inserted: FakeDoc[] = [];
  const matchesClaim = (doc: FakeDoc) => {
    if (doc.kind !== ACCOUNTING_SYNC_JOB_KIND) return false;
    const data = (doc.data as Record<string, unknown> | undefined) ?? {};
    const state = data.state;
    if (state === 'queued') return true;
    if (state !== 'processing') return false;
    const leaseUntil = data.leaseUntil;
    return leaseUntil instanceof Date && leaseUntil.getTime() <= Date.now();
  };
  const collection: AccountingJobCollection = {
    async findOneAndUpdate(filter, update) {
      const doc = docs.find((entry) => {
        if (entry.kind !== filter.kind) return false;
        return matchesClaim(entry);
      });
      if (!doc) return null;
      for (const [key, value] of Object.entries((update.$set as Record<string, unknown>) || {})) {
        const [root, child] = key.split('.');
        if (child) {
          doc[root] = { ...(doc[root] || {}), [child]: value };
        } else {
          doc[root] = value;
        }
      }
      return doc;
    },
    async updateOne(filter, update) {
      const doc = docs.find(
        (entry) =>
          String(entry._id) === String(filter._id) &&
          (filter.user === undefined || String(entry.user) === String(filter.user)) &&
          (filter.kind === undefined || entry.kind === filter.kind),
      );
      if (!doc) return { modifiedCount: 0 };
      for (const [key, value] of Object.entries((update.$set as Record<string, unknown>) || {})) {
        const [root, child] = key.split('.');
        if (child) {
          doc[root] = {
            ...((doc[root] as Record<string, unknown> | undefined) || {}),
            [child]: value,
          };
        } else {
          doc[root] = value;
        }
      }
      for (const key of Object.keys((update.$unset as Record<string, unknown>) || {})) {
        const [root, child] = key.split('.');
        const nested = doc[root] as Record<string, unknown> | undefined;
        if (child && nested) delete nested[child];
      }
      return { modifiedCount: 1 };
    },
    async insertOne(doc) {
      inserted.push(doc);
      return { insertedId: doc._id };
    },
  };
  return { collection, docs, inserted };
}

describe('accounting sync durable worker drain', () => {
  it('skips when accounting sync is not configured', async () => {
    const { collection } = makeCollection([]);
    const summary = await drainAccountingSyncJobs({
      collection,
      env: {} as NodeJS.ProcessEnv,
    });
    expect(summary).toMatchObject({ skipped: 'not_configured', claimed: 0 });
  });

  it('claims a queued job with a lease, syncs it and updates the invoice once', async () => {
    const inv = invoice();
    const { collection, docs, inserted } = makeCollection([
      {
        _id: 'job-1',
        user: 'u1',
        kind: ACCOUNTING_SYNC_JOB_KIND,
        data: {
          invoiceId: 'inv-1',
          invoiceNumber: inv.invoiceNumber,
          state: 'queued',
          attempts: 0,
          invoice: inv,
        },
      },
      {
        _id: 'inv-1',
        user: 'u1',
        kind: 'india_invoice',
        data: { invoiceNumber: inv.invoiceNumber },
      },
    ]);
    const adapter = {
      provider: 'tally' as const,
      configured: true,
      syncInvoice: jest.fn(async () => ({
        ok: true as const,
        provider: 'tally' as const,
        reference: 'TALLY-1',
        status: 200,
      })),
    };
    const now = new Date('2026-12-27T10:00:00.000Z');
    const summary = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      ownerId: 'worker-a',
      leaseMs: 30_000,
      now: () => now,
      parseId: (id) => id,
    });
    expect(summary).toMatchObject({ claimed: 1, synced: 1, deadLettered: 0 });
    expect(dataOf(docs[0])).toMatchObject({
      state: 'synced',
      reference: 'TALLY-1',
      attempts: 1,
    });
    expect(dataOf(docs[0]).leaseOwner).toBeUndefined();
    expect(dataOf(docs[0]).leaseUntil).toBeUndefined();
    expect(dataOf(docs[1]).accountingSync).toMatchObject({
      provider: 'tally',
      reference: 'TALLY-1',
      status: 'synced',
      jobId: 'job-1',
    });
    expect(inserted).toHaveLength(0);

    const repeat = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      parseId: (id) => id,
    });
    expect(repeat).toMatchObject({ claimed: 0, synced: 0 });
    expect(adapter.syncInvoice).toHaveBeenCalledTimes(1);
  });

  it('reclaims a processing job whose lease expired (crashed worker)', async () => {
    const inv = invoice();
    const { collection, docs } = makeCollection([
      {
        _id: 'job-2',
        user: 'u1',
        kind: ACCOUNTING_SYNC_JOB_KIND,
        data: {
          invoiceId: 'inv-2',
          invoiceNumber: inv.invoiceNumber,
          state: 'processing',
          leaseOwner: 'dead-worker',
          leaseUntil: new Date(Date.now() - 60_000),
          invoice: inv,
        },
      },
    ]);
    const adapter = {
      provider: 'tally' as const,
      configured: true,
      syncInvoice: jest.fn(async () => ({
        ok: true as const,
        provider: 'tally' as const,
        reference: 'TALLY-2',
        status: 200,
      })),
    };
    const summary = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      parseId: (id) => id,
    });
    expect(summary).toMatchObject({ claimed: 1, synced: 1 });
    expect(dataOf(docs[0]).state).toBe('synced');
  });

  it('does not double-claim a job held by an active lease on another worker', async () => {
    const inv = invoice();
    const { collection } = makeCollection([
      {
        _id: 'job-lease',
        user: 'u1',
        kind: ACCOUNTING_SYNC_JOB_KIND,
        data: {
          invoiceId: 'inv-lease',
          invoiceNumber: inv.invoiceNumber,
          state: 'processing',
          leaseOwner: 'other-worker',
          leaseUntil: new Date(Date.now() + 60_000),
          invoice: inv,
        },
      },
    ]);
    const adapter = {
      provider: 'tally' as const,
      configured: true,
      syncInvoice: jest.fn(),
    };
    const summary = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      parseId: (id) => id,
    });
    expect(summary).toMatchObject({ claimed: 0, synced: 0 });
    expect(adapter.syncInvoice).not.toHaveBeenCalled();
  });

  it('dead-letters failed jobs and writes a DLQ row without retrying on next drain', async () => {
    const inv = invoice();
    const { collection, docs, inserted } = makeCollection([
      {
        _id: 'job-3',
        user: 'u1',
        kind: ACCOUNTING_SYNC_JOB_KIND,
        data: {
          invoiceId: 'inv-3',
          invoiceNumber: inv.invoiceNumber,
          state: 'queued',
          invoice: inv,
        },
      },
    ]);
    const adapter = {
      provider: 'zoho' as const,
      configured: true,
      syncInvoice: jest.fn(async () => {
        throw new AccountingSyncError(503, 'accounting_sync_not_configured', 'not configured');
      }),
    };
    const summary = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      parseId: (id) => id,
    });
    expect(summary).toMatchObject({ claimed: 1, synced: 0, deadLettered: 1 });
    expect(dataOf(docs[0])).toMatchObject({
      state: 'dead_letter',
      error: { code: 'accounting_sync_not_configured', status: 503 },
    });
    expect(inserted[0]).toMatchObject({
      kind: ACCOUNTING_SYNC_DLQ_KIND,
      data: { jobId: 'job-3', code: 'accounting_sync_not_configured' },
    });
    const repeat = await drainAccountingSyncJobs({
      collection,
      adapter,
      env: {} as NodeJS.ProcessEnv,
      parseId: (id) => id,
    });
    expect(repeat.claimed).toBe(0);
  });
});
