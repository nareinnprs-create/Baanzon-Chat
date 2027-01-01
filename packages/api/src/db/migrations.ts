import {
  buildIndexWithRetry,
  chatProjectWorkspaceMigration,
  runMigrations,
} from '@librechat/data-schemas';
import type {
  Migration,
  MigrationConnection,
  MigrationContext,
  MigrationRunResult,
} from '@librechat/data-schemas';

interface IndexMigrationSpec {
  id: string;
  name: string;
  collection: string;
  indexes: Array<{ keys: Record<string, 1 | -1>; options?: Record<string, unknown> }>;
}

/**
 * Indexes that must exist even when a deployment runs with `MONGO_AUTO_INDEX=false`
 * (the production default). Each spec mirrors the schema index so `syncIndexes`
 * does not drop/rebuild anything when autoIndex is on.
 */
const INDEX_MIGRATION_SPECS: IndexMigrationSpec[] = [
  {
    id: '003-workflow-controls-indexes',
    name: 'workflow control indexes',
    collection: 'workflow_controls',
    indexes: [
      { keys: { runId: 1, user: 1, tenantId: 1 }, options: { unique: true } },
      { keys: { requestedAction: 1, updatedAt: 1 } },
      { keys: { user: 1, state: 1, updatedAt: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '004-workflow-triggers-indexes',
    name: 'workflow trigger indexes',
    collection: 'workflow_triggers',
    indexes: [
      { keys: { workflowId: 1, createdAt: -1, _id: -1 } },
      { keys: { createdBy: 1, createdAt: -1, _id: -1 } },
      { keys: { enabled: 1, nextRunAt: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '005-workflow-runs-indexes',
    name: 'workflow run indexes',
    collection: 'workflow_runs',
    indexes: [
      { keys: { runId: 1, tenantId: 1 }, options: { unique: true } },
      { keys: { workflowId: 1, createdAt: -1, _id: -1 } },
      { keys: { user: 1, createdAt: -1, _id: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '006-workflows-indexes',
    name: 'workflow indexes',
    collection: 'workflows',
    indexes: [
      { keys: { slug: 1, tenantId: 1 }, options: { unique: true } },
      { keys: { enabled: 1, createdAt: -1, _id: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '007-notifications-indexes',
    name: 'notification inbox indexes',
    collection: 'notifications',
    indexes: [{ keys: { userId: 1, read: 1, createdAt: -1, _id: -1 } }, { keys: { tenantId: 1 } }],
  },
  {
    id: '008-indiarecords-indexes',
    name: 'india record lookup indexes',
    collection: 'indiarecords',
    indexes: [
      { keys: { user: 1, kind: 1, createdAt: -1 } },
      { keys: { user: 1 } },
      { keys: { kind: 1 } },
    ],
  },
  {
    id: '009-artifacts-indexes',
    name: 'artifact list indexes',
    collection: 'artifacts',
    indexes: [
      { keys: { user: 1, createdAt: -1, _id: -1 } },
      { keys: { conversationId: 1, createdAt: -1, _id: -1 } },
    ],
  },
  {
    id: '010-indiarecords-upi-reference-index',
    name: 'india UPI payment reference unique index',
    collection: 'indiarecords',
    indexes: [
      {
        keys: { kind: 1, 'data.providerTxnId': 1 },
        options: {
          unique: true,
          name: 'india_payment_providerTxnId_unique',
          partialFilterExpression: {
            kind: 'india_payment',
            'data.providerTxnId': { $type: 'string' },
          },
        },
      },
    ],
  },
  {
    id: '011-billingpayments-indexes',
    name: 'billing payment reservation indexes',
    collection: 'billingpayments',
    indexes: [
      { keys: { source: 1, externalId: 1 }, options: { unique: true } },
      { keys: { tokenHash: 1 }, options: { sparse: true } },
      { keys: { userId: 1, createdAt: -1 } },
    ],
  },
  {
    id: '012-billingwebhookevents-indexes',
    name: 'billing webhook event dedupe indexes',
    collection: 'billingwebhookevents',
    indexes: [
      { keys: { eventId: 1 }, options: { unique: true } },
      { keys: { createdAt: 1 }, options: { expireAfterSeconds: 30 * 24 * 60 * 60 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes',
    name: 'marketplace and artifact gallery indexes',
    collection: 'agent_marketplace_listings',
    indexes: [
      { keys: { kind: 1, status: 1, tenantId: 1, updatedAt: -1 } },
      { keys: { authorId: 1, tenantId: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes-skill',
    name: 'skill marketplace indexes',
    collection: 'skill_marketplace_listings',
    indexes: [
      { keys: { kind: 1, status: 1, tenantId: 1, updatedAt: -1 } },
      { keys: { authorId: 1, tenantId: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes-agent-installs',
    name: 'agent marketplace install indexes',
    collection: 'agent_marketplace_installs',
    indexes: [
      { keys: { listingId: 1, userId: 1 } },
      { keys: { userId: 1, kind: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes-skill-installs',
    name: 'skill marketplace install indexes',
    collection: 'skill_marketplace_installs',
    indexes: [
      { keys: { listingId: 1, userId: 1 } },
      { keys: { userId: 1, kind: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes-agent-reviews',
    name: 'agent marketplace review indexes',
    collection: 'agent_marketplace_reviews',
    indexes: [
      { keys: { listingId: 1, userId: 1 } },
      { keys: { listingId: 1, updatedAt: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-marketplace-gallery-indexes-skill-reviews',
    name: 'skill marketplace review indexes',
    collection: 'skill_marketplace_reviews',
    indexes: [
      { keys: { listingId: 1, userId: 1 } },
      { keys: { listingId: 1, updatedAt: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '013-artifact-gallery-indexes',
    name: 'artifact gallery indexes',
    collection: 'artifact_gallery',
    indexes: [
      { keys: { tenantId: 1, publishedAt: -1 } },
      { keys: { artifactId: 1, userId: 1 } },
      { keys: { type: 1, publishedAt: -1 } },
    ],
  },
  {
    id: '014-user-exports-indexes',
    name: 'user export job indexes',
    collection: 'user_exports',
    indexes: [{ keys: { userId: 1, createdAt: -1 } }, { keys: { status: 1, expiresAt: 1 } }],
  },
  {
    id: '015-user-exports-tenant-index',
    name: 'user export tenant index',
    collection: 'user_exports',
    indexes: [{ keys: { tenantId: 1, userId: 1, createdAt: -1 } }, { keys: { tenantId: 1 } }],
  },
  {
    id: '016-usage-counters-indexes',
    name: 'usage counter lookup indexes',
    collection: 'usage_counters',
    indexes: [{ keys: { key: 1 } }, { keys: { tenantId: 1 } }],
  },
  {
    id: '017-ops-audit-indexes',
    name: 'ops audit trail indexes',
    collection: 'ops_audit',
    indexes: [
      { keys: { at: -1 } },
      { keys: { action: 1, at: -1 } },
      { keys: { actor: 1, at: -1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '018-ops-settings-indexes',
    name: 'ops settings tenant index',
    collection: 'ops_settings',
    indexes: [{ keys: { tenantId: 1 } }],
  },
  {
    id: '019-student-verifications-indexes',
    name: 'student verification lookup indexes',
    collection: 'student_verifications',
    indexes: [
      { keys: { userId: 1, status: 1, createdAt: -1 } },
      { keys: { hash: 1, status: 1 } },
      { keys: { tenantId: 1 } },
    ],
  },
  {
    id: '020-rag-chunks-indexes',
    name: 'RAG chunk vector/token indexes',
    collection: 'rag_chunks',
    indexes: [
      {
        keys: { collectionId: 1, documentId: 1, chunkIndex: 1 },
        options: { unique: true, name: 'rag_chunk_identity' },
      },
      { keys: { collectionId: 1 }, options: { name: 'rag_chunk_collection' } },
      { keys: { collectionId: 1, tokens: 1 }, options: { name: 'rag_chunk_tokens' } },
      {
        keys: { tenantId: 1, collectionId: 1, tokens: 1 },
        options: { name: 'rag_chunk_tenant_tokens' },
      },
      {
        keys: { tenantId: 1, collectionId: 1 },
        options: { name: 'rag_chunk_tenant_collection' },
      },
      { keys: { tenantId: 1 }, options: { name: 'rag_chunk_tenant' } },
    ],
  },
  {
    id: '021-datalab-dashboards-indexes',
    name: 'DataLab dashboard indexes',
    collection: 'datalab_dashboards',
    indexes: [
      { keys: { userId: 1, createdAt: -1 } },
      {
        keys: { shareToken: 1 },
        options: {
          unique: true,
          name: 'datalab_share_token_unique',
          partialFilterExpression: { shareToken: { $type: 'string' } },
        },
      },
      { keys: { tenantId: 1 } },
    ],
  },
];

function createIndexMigration(spec: IndexMigrationSpec): Migration {
  return {
    id: spec.id,
    name: spec.name,
    engine: 'mongo',
    async up(context: MigrationContext): Promise<void> {
      const db = context.connection?.db;
      if (db == null) {
        throw new Error(`${spec.id}: an injected connection is required`);
      }
      const collection = db.collection(spec.collection);
      for (const { keys, options } of spec.indexes) {
        const label = `${spec.collection}_${Object.keys(keys).join('_')}`;
        await buildIndexWithRetry(() => collection.createIndex(keys, options), label);
      }
    },
  };
}

export const INDEX_MIGRATIONS: Migration[] = INDEX_MIGRATION_SPECS.map(createIndexMigration);

interface LegacyRagChunkDb {
  collection(name: string): {
    distinct?(field: string, filter?: Record<string, unknown>): Promise<unknown[]>;
    find?(
      filter: Record<string, unknown>,
      options?: Record<string, unknown>,
    ): { toArray(): Promise<Array<Record<string, unknown>>> };
    updateMany?(
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
    ): Promise<{ modifiedCount?: number }>;
  };
}

/**
 * Tags legacy `rag_chunks` rows that predate tenant tagging. Rows inherit the
 * `tenantId` of their owning KnowledgeCollection when it has one; otherwise
 * they fall back to `RAG_LEGACY_TENANT_ID` / `DEFAULT_TENANT_ID` / `default`.
 * Idempotent: only rows with no `tenantId` are touched.
 */
export const ragLegacyTenantBackfillMigration: Migration = {
  id: '022-rag-legacy-tenant-backfill',
  name: 'RAG legacy chunk tenant tagging',
  engine: 'mongo',
  async up(context: MigrationContext): Promise<void> {
    const db = context.connection?.db as LegacyRagChunkDb | undefined | null;
    if (db == null) {
      throw new Error('022-rag-legacy-tenant-backfill: an injected connection is required');
    }
    const chunks = db.collection('rag_chunks');
    const updateMany = chunks.updateMany?.bind(chunks);
    if (typeof updateMany !== 'function') {
      throw new Error('022-rag-legacy-tenant-backfill: collection.updateMany is required');
    }
    const legacyFilter = { tenantId: { $exists: false } };
    const fallbackTenant =
      process.env.RAG_LEGACY_TENANT_ID?.trim() ||
      process.env.DEFAULT_TENANT_ID?.trim() ||
      'default';

    const rawCollectionIds =
      typeof chunks.distinct === 'function'
        ? await chunks.distinct('collectionId', legacyFilter)
        : [];
    const collectionIds = (Array.isArray(rawCollectionIds) ? rawCollectionIds : []).filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );

    const tenantByCollection = new Map<string, string>();
    if (collectionIds.length > 0) {
      const knowledge = db.collection('knowledgecollections');
      if (typeof knowledge.find === 'function') {
        const rows = await knowledge
          .find({ id: { $in: collectionIds } }, { projection: { id: 1, tenantId: 1 } })
          .toArray();
        for (const row of rows) {
          if (typeof row.id === 'string' && typeof row.tenantId === 'string' && row.tenantId) {
            tenantByCollection.set(row.id, row.tenantId);
          }
        }
      }
    }

    for (const [collectionId, tenantId] of tenantByCollection) {
      await updateMany({ ...legacyFilter, collectionId }, { $set: { tenantId } });
    }
    const remaining = collectionIds.filter((id) => !tenantByCollection.has(id));
    if (fallbackTenant) {
      if (remaining.length > 0) {
        await updateMany(
          { ...legacyFilter, collectionId: { $in: remaining } },
          { $set: { tenantId: fallbackTenant } },
        );
      }
      // Legacy rows with no collectionId (or an unknown one) still get a tag.
      await updateMany(
        { ...legacyFilter, collectionId: { $nin: collectionIds } },
        { $set: { tenantId: fallbackTenant } },
      );
    }
  },
};

/**
 * Boot-time Mongo migrations, applied once per deployment through the ledger
 * runner. `chatProjectWorkspaceMigration` builds the workspace-scoped project
 * index; the remaining entries build the workflow/notification/India/artifact
 * indexes and tag legacy RAG chunks, which a deployment running with
 * `MONGO_AUTO_INDEX=false` would otherwise never receive.
 */
export const BOOT_MIGRATIONS: Migration[] = [
  chatProjectWorkspaceMigration,
  ...INDEX_MIGRATIONS,
  ragLegacyTenantBackfillMigration,
];

export async function runBootMigrations(
  connection: MigrationConnection,
): Promise<MigrationRunResult> {
  return runMigrations({ connection, migrations: BOOT_MIGRATIONS });
}

/** Collections whose tenant isolation relies on a tenantId-containing index. */
export const TENANT_VERIFY_COLLECTIONS = [
  'users',
  'roles',
  'agents',
  'conversations',
  'messages',
  'presets',
  'agentcategories',
  'accessroles',
  'conversationtags',
  'mcpservers',
  'files',
  'groups',
  'skillsyncstatuses',
  'user_exports',
  'usage_counters',
  'ops_audit',
  'ops_settings',
  'student_verifications',
  'rag_chunks',
  'datalab_dashboards',
] as const;

interface IndexInfo {
  name?: string;
  key?: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

interface VerifyConnection {
  readonly db?: {
    collection(name: string): { indexes(): Promise<IndexInfo[]> };
  } | null;
}

export interface TenantIndexVerification {
  ok: boolean;
  checked: string[];
  skipped: string[];
  missing: string[];
}

/**
 * Verifies tenant-scoped collections carry at least one index whose key includes
 * `tenantId`. Missing collections are skipped (fresh database before first write).
 */
export async function verifyTenantIndexes(
  connection: VerifyConnection,
  collections: readonly string[] = TENANT_VERIFY_COLLECTIONS,
): Promise<TenantIndexVerification> {
  const db = connection.db;
  if (db == null) {
    throw new Error('verifyTenantIndexes: an injected connection is required');
  }
  const result: TenantIndexVerification = { ok: true, checked: [], skipped: [], missing: [] };
  for (const name of collections) {
    let indexes: IndexInfo[];
    try {
      indexes = await db.collection(name).indexes();
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error as { code?: number }).code === 26) {
        result.skipped.push(name);
        continue;
      }
      throw error;
    }
    result.checked.push(name);
    const hasTenantIndex = indexes.some(
      (index) => index.key != null && Object.prototype.hasOwnProperty.call(index.key, 'tenantId'),
    );
    if (!hasTenantIndex) {
      result.missing.push(name);
      result.ok = false;
    }
  }
  return result;
}

export interface BootMigrationVerification {
  ok: boolean;
  expected: string[];
  missing: string[];
}

/**
 * Startup/deploy gate: every BOOT_MIGRATIONS id must be recorded in the
 * `_baanzon_migrations` ledger. Deploy scripts run `run-migrations.js` first;
 * the server calls this after `runBootMigrations` to fail closed if a
 * migration was skipped or the ledger write did not land.
 */
export async function verifyBootMigrations(
  connection: MigrationConnection,
): Promise<BootMigrationVerification> {
  const db = (connection as unknown as { db?: unknown }).db as
    | {
        collection(name: string): {
          findOne(filter: Record<string, unknown>): Promise<Record<string, unknown> | null>;
        };
      }
    | undefined
    | null;
  if (db == null) {
    throw new Error('verifyBootMigrations: an injected connection is required');
  }
  const ledger = db.collection('_baanzon_migrations');
  const expected = BOOT_MIGRATIONS.map((migration) => migration.id);
  const missing: string[] = [];
  for (const id of expected) {
    const row = await ledger.findOne({ id });
    if (row == null) {
      missing.push(id);
    }
  }
  return { ok: missing.length === 0, expected, missing };
}

export interface UpiReferenceIndexVerification {
  ok: boolean;
  skipped: boolean;
  present: boolean;
}

/**
 * Verifies the partial unique index that stops one UPI provider reference
 * (UTR) from settling two payments across accounts. A missing collection is
 * skipped (fresh database); a present collection without the index fails.
 */
export async function verifyUpiReferenceIndex(
  connection: VerifyConnection,
): Promise<UpiReferenceIndexVerification> {
  const db = connection.db;
  if (db == null) {
    throw new Error('verifyUpiReferenceIndex: an injected connection is required');
  }
  let indexes: IndexInfo[];
  try {
    indexes = await db.collection('indiarecords').indexes();
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error as { code?: number }).code === 26) {
      return { ok: true, skipped: true, present: false };
    }
    throw error;
  }
  const present = indexes.some(
    (index) =>
      index.unique === true &&
      index.key != null &&
      Object.prototype.hasOwnProperty.call(index.key, 'data.providerTxnId') &&
      Object.prototype.hasOwnProperty.call(index.key, 'kind'),
  );
  return { ok: present, skipped: false, present };
}
