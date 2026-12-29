import {
  BOOT_MIGRATIONS,
  INDEX_MIGRATIONS,
  TENANT_VERIFY_COLLECTIONS,
  runBootMigrations,
  verifyTenantIndexes,
  verifyUpiReferenceIndex,
} from './migrations';

interface FakeIndexCall {
  collection: string;
  keys: object;
  options?: object;
}

function createFakeConnection() {
  const indexCalls: FakeIndexCall[] = [];
  const ledgerRows: Array<Record<string, unknown>> = [];
  const collections = new Map<
    string,
    { createIndex: jest.Mock; findOne: jest.Mock; insertOne: jest.Mock }
  >();
  const getCollection = (name: string) => {
    if (!collections.has(name)) {
      collections.set(name, {
        createIndex: jest.fn(async (keys: object, options?: object) => {
          indexCalls.push({ collection: name, keys, options });
          return 'ok';
        }),
        findOne: jest.fn(async (filter: Record<string, unknown>) =>
          ledgerRows.find((row) => row.id === filter.id),
        ),
        insertOne: jest.fn(async (doc: Record<string, unknown>) => {
          ledgerRows.push(doc);
          return { acknowledged: true };
        }),
      });
    }
    return collections.get(name)!;
  };
  return {
    indexCalls,
    ledgerRows,
    connection: { db: { collection: getCollection } },
  };
}

describe('boot migrations', () => {
  it('has unique ids and includes the chat project workspace migration', () => {
    const ids = BOOT_MIGRATIONS.map((migration) => migration.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('002-chat-project-workspace');
  });

  it('creates workflow control, trigger, run, workflow, notification, india and artifact indexes', async () => {
    const { connection, indexCalls, ledgerRows } = createFakeConnection();
    const result = await runBootMigrations(connection);

    expect(result.applied).toHaveLength(BOOT_MIGRATIONS.length);
    expect(result.raced).toEqual([]);
    expect(ledgerRows).toHaveLength(BOOT_MIGRATIONS.length);

    const byCollection = (name: string) =>
      indexCalls.filter((call) => call.collection === name).map((call) => call.keys);

    expect(byCollection('chatprojects')).toContainEqual({
      workspaceId: 1,
      user: 1,
      lastConversationAt: -1,
      _id: -1,
    });
    expect(byCollection('workflow_controls')).toContainEqual({
      runId: 1,
      user: 1,
      tenantId: 1,
    });
    expect(byCollection('workflow_triggers')).toContainEqual({ enabled: 1, nextRunAt: 1 });
    expect(byCollection('workflow_runs')).toContainEqual({ runId: 1, tenantId: 1 });
    expect(byCollection('workflows')).toContainEqual({ slug: 1, tenantId: 1 });
    expect(byCollection('notifications')).toContainEqual({
      userId: 1,
      read: 1,
      createdAt: -1,
      _id: -1,
    });
    expect(byCollection('indiarecords')).toContainEqual({ user: 1, kind: 1, createdAt: -1 });
    expect(byCollection('indiarecords')).toContainEqual({ kind: 1, 'data.providerTxnId': 1 });
    expect(byCollection('billingpayments')).toContainEqual({ source: 1, externalId: 1 });
    expect(byCollection('billingwebhookevents')).toContainEqual({ eventId: 1 });
    expect(byCollection('artifacts')).toContainEqual({ user: 1, createdAt: -1, _id: -1 });
    expect(byCollection('agent_marketplace_listings')).toContainEqual({
      kind: 1,
      status: 1,
      tenantId: 1,
      updatedAt: -1,
    });
    expect(byCollection('agent_marketplace_installs')).toContainEqual({
      listingId: 1,
      userId: 1,
    });
    expect(byCollection('agent_marketplace_reviews')).toContainEqual({
      listingId: 1,
      updatedAt: -1,
    });
    expect(byCollection('skill_marketplace_listings')).toContainEqual({
      authorId: 1,
      tenantId: 1,
    });
    expect(byCollection('skill_marketplace_installs')).toContainEqual({ userId: 1, kind: 1 });
    expect(byCollection('skill_marketplace_reviews')).toContainEqual({ tenantId: 1 });
    expect(byCollection('artifact_gallery')).toContainEqual({ tenantId: 1, publishedAt: -1 });
    expect(byCollection('user_exports')).toContainEqual({ userId: 1, createdAt: -1 });
    expect(byCollection('user_exports')).toContainEqual({ status: 1, expiresAt: 1 });

    const upiIndex = indexCalls.find(
      (call) =>
        call.collection === 'indiarecords' &&
        (call.keys as Record<string, number>)['data.providerTxnId'] === 1,
    );
    expect(upiIndex?.options).toMatchObject({
      unique: true,
      partialFilterExpression: {
        kind: 'india_payment',
        'data.providerTxnId': { $type: 'string' },
      },
    });
  });

  it('marks unique index specs as unique', () => {
    const uniqueCalls = createFakeConnection();
    return runBootMigrations(uniqueCalls.connection).then(() => {
      const controlUnique = uniqueCalls.indexCalls.find(
        (call) =>
          call.collection === 'workflow_controls' &&
          (call.keys as Record<string, number>).runId === 1 &&
          (call.keys as Record<string, number>).user === 1,
      );
      expect(controlUnique?.options).toEqual({ unique: true });
    });
  });

  it('skips already-applied migrations on rerun', async () => {
    const { connection, indexCalls } = createFakeConnection();
    await runBootMigrations(connection);
    const migrationCalls = () =>
      indexCalls.filter((call) => call.collection !== '_baanzon_migrations').length;
    const firstCount = migrationCalls();
    const second = await runBootMigrations(connection);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toHaveLength(BOOT_MIGRATIONS.length);
    expect(migrationCalls()).toBe(firstCount);
  });

  it('each index migration fails clearly without a connection', async () => {
    for (const migration of INDEX_MIGRATIONS) {
      await expect(migration.up({ ledgerName: 'ledger' })).rejects.toThrow(/injected connection/);
    }
  });
});

describe('verifyTenantIndexes', () => {
  it('flags collections without a tenantId index and skips missing collections', async () => {
    const indexesByCollection: Record<
      string,
      Array<{ name: string; key: Record<string, number> }>
    > = {
      users: [{ name: 'email_1_tenantId_1', key: { email: 1, tenantId: 1 } }],
      agents: [{ name: 'id_1', key: { id: 1 } }],
    };
    const connection = {
      db: {
        collection: (name: string) => ({
          indexes: async () => {
            if (!(name in indexesByCollection)) {
              const error = new Error('ns does not exist') as Error & { code: number };
              error.code = 26;
              throw error;
            }
            return indexesByCollection[name];
          },
        }),
      },
    };

    const result = await verifyTenantIndexes(connection, ['users', 'agents', 'roles']);

    expect(result.ok).toBe(false);
    expect(result.checked).toEqual(['users', 'agents']);
    expect(result.skipped).toEqual(['roles']);
    expect(result.missing).toEqual(['agents']);
  });

  it('passes when every present collection has a tenantId index', async () => {
    const connection = {
      db: {
        collection: () => ({
          indexes: async () => [{ name: 'x', key: { tenantId: 1, id: 1 } }],
        }),
      },
    };
    const result = await verifyTenantIndexes(connection, ['users', 'agents']);
    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
    expect(TENANT_VERIFY_COLLECTIONS).toContain('conversations');
  });

  it('throws without a connection', async () => {
    await expect(verifyTenantIndexes({})).rejects.toThrow(/injected connection/);
  });
});

describe('verifyUpiReferenceIndex', () => {
  it('passes when the partial unique UPI reference index exists', async () => {
    const connection = {
      db: {
        collection: () => ({
          indexes: async () => [
            { name: 'user_1_kind_1_createdAt_-1', key: { user: 1, kind: 1, createdAt: -1 } },
            {
              name: 'india_payment_providerTxnId_unique',
              key: { kind: 1, 'data.providerTxnId': 1 },
              unique: true,
            },
          ],
        }),
      },
    };
    await expect(verifyUpiReferenceIndex(connection)).resolves.toEqual({
      ok: true,
      skipped: false,
      present: true,
    });
  });

  it('fails when the index is missing or non-unique, and skips a fresh collection', async () => {
    const nonUnique = {
      db: {
        collection: () => ({
          indexes: async () => [{ key: { kind: 1, 'data.providerTxnId': 1 } }],
        }),
      },
    };
    await expect(verifyUpiReferenceIndex(nonUnique)).resolves.toMatchObject({
      ok: false,
      present: false,
    });

    const missingCollection = {
      db: {
        collection: () => ({
          indexes: async () => {
            const error = new Error('ns does not exist') as Error & { code: number };
            error.code = 26;
            throw error;
          },
        }),
      },
    };
    await expect(verifyUpiReferenceIndex(missingCollection)).resolves.toEqual({
      ok: true,
      skipped: true,
      present: false,
    });
    await expect(verifyUpiReferenceIndex({})).rejects.toThrow(/injected connection/);
  });
});
