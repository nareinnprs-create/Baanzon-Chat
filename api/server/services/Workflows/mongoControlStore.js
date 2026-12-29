/**
 * MongoDB-backed WorkflowControlDurableStore adapter over the data-schemas
 * workflow control methods. Returns undefined when the methods are unavailable
 * (e.g. unit tests that mock `~/models`), so callers fall back to the pure
 * in-memory controller store.
 */

function toIso(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return value;
  }
  return new Date().toISOString();
}

function mapDoc(doc) {
  if (!doc) {
    return null;
  }
  return {
    userId: doc.user?.toString?.() ?? String(doc.user),
    runId: doc.runId,
    state: doc.state,
    ...(doc.ownerId != null ? { ownerId: doc.ownerId } : {}),
    updatedAt: toIso(doc.updatedAt),
    ...(doc.requestedAction != null ? { requestedAction: doc.requestedAction } : {}),
    ...(doc.pendingApproval != null ? { pendingApproval: doc.pendingApproval } : {}),
    ...(doc.checkpoint != null ? { checkpoint: doc.checkpoint } : {}),
    ...(doc.tenantId != null ? { tenantId: doc.tenantId } : {}),
  };
}

function createMongoWorkflowDurableStore(methods) {
  if (
    methods == null ||
    typeof methods.saveWorkflowControlRecord !== 'function' ||
    typeof methods.getWorkflowControlRecord !== 'function'
  ) {
    return undefined;
  }

  return {
    async save(record) {
      const input = {
        userId: record.userId,
        runId: record.runId,
        state: record.state,
        updatedAt: record.updatedAt,
      };
      if (record.ownerId !== undefined) {
        input.ownerId = record.ownerId;
      }
      if (record.requestedAction !== undefined) {
        input.requestedAction = record.requestedAction;
      }
      if (record.pendingApproval !== undefined) {
        input.pendingApproval = record.pendingApproval;
      }
      if (record.checkpoint !== undefined) {
        input.checkpoint = record.checkpoint;
      }
      await methods.saveWorkflowControlRecord(input);
    },
    async get(userId, runId) {
      return mapDoc(await methods.getWorkflowControlRecord(userId, runId));
    },
    async claimAction(userId, runId, requestedAt) {
      if (typeof methods.claimWorkflowControlAction !== 'function') {
        return null;
      }
      return mapDoc(await methods.claimWorkflowControlAction(userId, runId, requestedAt));
    },
    async delete(userId, runId) {
      if (typeof methods.deleteWorkflowControlRecord === 'function') {
        await methods.deleteWorkflowControlRecord(userId, runId);
      }
    },
  };
}

module.exports = { createMongoWorkflowDurableStore };
