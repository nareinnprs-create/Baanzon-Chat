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

/**
 * Boot-time Mongo migrations, applied once per deployment through the ledger
 * runner. `chatProjectWorkspaceMigration` builds the workspace-scoped project
 * index; the remaining entries build the workflow/notification/India/artifact
 * indexes, which a deployment running with `MONGO_AUTO_INDEX=false` would
 * otherwise never receive.
 */
export const BOOT_MIGRATIONS: Migration[] = [chatProjectWorkspaceMigration, ...INDEX_MIGRATIONS];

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
] as const;

interface IndexInfo {
  name?: string;
  key?: Record<string, unknown>;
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
