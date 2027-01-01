import type { RoleMethods, RoleDeps } from './role';
import {
  createOpenIDRefreshFlightMethods,
  type OpenIDRefreshFlightMethods,
} from './openidRefreshFlight';
import {
  createRefreshTokenBridgeMethods,
  type RefreshTokenBridgeMethods,
} from './refreshTokenBridge';
import { createSessionMethods, DEFAULT_REFRESH_TOKEN_EXPIRY, type SessionMethods } from './session';
import { createUserMethods, DEFAULT_SESSION_EXPIRY, type UserMethods } from './user';
import { createFileMethods, type FileMethods, type FileOwnerScope } from './file';
import { createTokenMethods, type TokenMethods } from './token';
import { createRoleMethods, RoleConflictError } from './role';
import { createKeyMethods, type KeyMethods } from './key';
/* Memories */
import { createMemoryMethods, type MemoryMethods } from './memory';
/* Brand kit */
import { createBrandKitMethods } from './brandKit';
/* Image editing history */
import { createImageEditMethods, type ImageEditMethods } from './imageEdit';
/* Web Push subscriptions */
import { createPushSubscriptionMethods, type PushSubscriptionMethods } from './pushSubscription';
/* Tool Favorites */
import {
  createToolFavoriteMethods,
  MAX_TOOL_FAVORITES,
  type ToolFavoriteMethods,
} from './favorite';
/* Agent Categories */
import { createAgentCategoryMethods, type AgentCategoryMethods } from './agentCategory';
/* Agent API Keys */
import { createAgentApiKeyMethods, type AgentApiKeyMethods } from './agentApiKey';
/* Developer OAuth clients */
import { createOAuthClientMethods, type OAuthClientMethods } from './oauthClient';
/* Public API: webhooks and batches */
import { createWebhookMethods, type WebhookMethods } from './webhook';
import { createBatchMethods, type BatchMethods } from './batch';
/* MCP Servers */
import { createMCPServerMethods, type MCPServerMethods } from './mcpServer';
import { createCodeEnvironmentMethods, type CodeEnvironmentMethods } from './codeEnvironment';
/* Plugin Auth */
import { createPluginAuthMethods, type PluginAuthMethods } from './pluginAuth';
/* Permissions */
import { createAccessRoleMethods, type AccessRoleMethods } from './accessRole';
import {
  createUserGroupMethods,
  runAfterTransaction,
  type UserGroupMethods,
  type UserGroupDeps,
} from './userGroup';
import { createAclEntryMethods, permissionBitSupersets, type AclEntryMethods } from './aclEntry';
import { createSystemGrantMethods, type SystemGrantMethods } from './systemGrant';
import {
  createAuditLogMethods,
  AUDIT_SCHEMA_VERSION,
  MAX_AUDIT_EXPORT_ROWS,
  MAX_AUDIT_LOG_LIMIT,
  MAX_AUDIT_VERIFY_ROWS,
  type AuditLogMethods,
} from './auditLog';
import { createShareMethods, type ShareMethods } from './share';
import { createTelemetryMethods, type TelemetryMethods } from './telemetry';
/* Tier 1 — Simple CRUD */
import { createActionMethods, type ActionMethods } from './action';
import { createAssistantMethods, type AssistantMethods } from './assistant';
import { createBannerMethods, type BannerMethods } from './banner';
import { createToolCallMethods, type ToolCallMethods } from './toolCall';
import { createCategoriesMethods, type CategoriesMethods } from './categories';
import { createPresetMethods, type PresetMethods } from './preset';
/* Tier 2 — Moderate (service deps injected) */
import { createConversationTagMethods, type ConversationTagMethods } from './conversationTag';
import { createConversationImportMethods, type ConversationImportMethods } from './import';
import {
  createMessageMethods,
  CLIENT_MESSAGE_SELECT,
  SUBAGENT_TRANSCRIPT_SOURCE_BYTE_LIMIT,
  type MessageMethods,
  type ParentSubagentTaskRecord,
  type SubagentThreadViewMessageRecord,
  type SubagentTaskResultClaim,
  type BackgroundToolResultClaim,
  type BackgroundToolResultRecord,
} from './message';
import {
  createConversationMethods,
  type AgentEventActorReconciliationStorageMetrics,
  type ConversationMethods,
  type ParentSubagentThreadRecord,
} from './conversation';
import { createChatProjectMethods, type ChatProjectMethods } from './chatProject';
import { createConnectorMethods, type ConnectorMethods } from './connector';
export type {
  ConnectorConnectionSummary,
  ConnectorConnectionWithTokens,
  UpsertConnectorConnectionInput,
  UpdateConnectorTokensInput,
} from './connector';
import { createCollabMethods, type CollabMethods } from './collab';
import { createIndiaRecordMethods } from './india';
export type { IndiaRecordMethods, IndiaRecordListOptions, IndiaRecord } from './india';
import { createDigestLockMethods, type DigestLockMethods } from './digestLock';
export type {
  DigestLockMethods,
  AcquireDigestLockParams,
  ReleaseDigestLockParams,
} from './digestLock';
import {
  createKnowledgeCollectionMethods,
  type KnowledgeCollectionMethods,
} from './knowledgeCollection';
export type {
  AssignConversationToProjectResult,
  ChatProjectSortBy,
  ChatProjectSortDirection,
  ChatProjectTitleHit,
  CreateChatProjectInput,
  DeleteChatProjectResult,
  ListChatProjectsOptions,
  ListChatProjectsResult,
  UpdateChatProjectInput,
} from './chatProject';
export type {
  CollabMethods,
  CreateCollabRoomInput,
  CreateCollabCommentInput,
  DeleteCollabCommentResult,
  ListCollabActivityOptions,
  ListCollabPresenceOptions,
  ListCollabRoomsOptions,
  UpdateCollabDraftInput,
  UpdateCollabDraftResult,
  UpsertCollabPresenceInput,
} from './collab';
/* Org hierarchy, message parts, agent runs, notifications (§45) */
import {
  createOrganizationMethods,
  ORGANIZATION_SLUG_MAX_LENGTH,
  slugifyOrganizationName,
  type OrganizationMethods,
} from './organization';
import { createMembershipMethods, type MembershipMethods } from './membership';
import {
  createWorkspaceMethods,
  WORKSPACE_SLUG_MAX_LENGTH,
  slugifyWorkspaceName,
  type WorkspaceMethods,
} from './workspace';
import { createMessagePartMethods, type MessagePartMethods } from './messagePart';
import {
  createAgentRunMethods,
  AGENT_RUN_LIST_DEFAULT_LIMIT,
  AGENT_RUN_LIST_MAX_LIMIT,
  type AgentRunMethods,
} from './agentRun';
import {
  createNotificationMethods,
  NOTIFICATION_LIST_DEFAULT_LIMIT,
  NOTIFICATION_LIST_MAX_LIMIT,
  type NotificationMethods,
} from './notification';
/* Tools, sources, citations, artifacts, workflows (§45) */
import { createToolMethods, TOOL_NAME_MAX_LENGTH, type ToolMethods } from './tool';
import {
  createToolVersionMethods,
  TOOL_VERSION_LIST_MAX_LIMIT,
  type ToolVersionMethods,
} from './toolVersion';
import { createToolPermissionMethods, type ToolPermissionMethods } from './toolPermission';
import {
  createSourceMethods,
  SOURCE_LIST_DEFAULT_LIMIT,
  SOURCE_LIST_MAX_LIMIT,
  type SourceMethods,
} from './source';
import { createCitationMethods, type CitationMethods } from './citation';
import {
  createArtifactMethods,
  ARTIFACT_LIST_DEFAULT_LIMIT,
  ARTIFACT_LIST_MAX_LIMIT,
  type ArtifactMethods,
} from './artifact';
import {
  createArtifactVersionMethods,
  ARTIFACT_VERSION_LIST_MAX_LIMIT,
  type ArtifactVersionMethods,
} from './artifactVersion';
import {
  createWorkflowMethods,
  WORKFLOW_SLUG_MAX_LENGTH,
  slugifyWorkflowName,
  type WorkflowMethods,
} from './workflow';
import {
  createWorkflowRunMethods,
  WORKFLOW_RUN_LIST_DEFAULT_LIMIT,
  WORKFLOW_RUN_LIST_MAX_LIMIT,
  type WorkflowRunMethods,
} from './workflowRun';
import {
  createWorkflowTriggerMethods,
  WORKFLOW_TRIGGER_LIST_DEFAULT_LIMIT,
  WORKFLOW_TRIGGER_LIST_MAX_LIMIT,
  WORKFLOW_TRIGGER_DUE_MAX_LIMIT,
  type WorkflowTriggerMethods,
} from './workflowTrigger';
import {
  createWorkflowControlMethods,
  WORKFLOW_CONTROL_LIST_DEFAULT_LIMIT,
  WORKFLOW_CONTROL_LIST_MAX_LIMIT,
  type WorkflowControlMethods,
} from './workflowControl';
import { createDeviceMethods, type DeviceMethods } from './device';
import { createSubscriptionMethods, type SubscriptionMethods } from './subscription';
import { createFlagOverrideMethods, type FlagOverrideMethods } from './flagOverride';
import { createPlanEntitlementMethods, type PlanEntitlementMethods } from './planEntitlement';
import {
  createEvalRunMethods,
  EVAL_RUN_LIST_DEFAULT_LIMIT,
  EVAL_RUN_LIST_MAX_LIMIT,
  type EvalRunMethods,
} from './evalRun';
import { createDeepResearchRunMethods, type DeepResearchRunMethods } from './deepResearchRun';
import { createUsageRecordMethods, type UsageRecordMethods } from './usageRecord';
import { createFeedbackMethods, type FeedbackMethods } from './feedback';
/* Tier 3 — Complex (heavier injection) */
import {
  createTxMethods,
  type TxMethods,
  type TxDeps,
  tokenValues,
  cacheTokenValues,
  premiumTokenValues,
  defaultRate,
} from './tx';
import { createTransactionMethods, type TransactionMethods } from './transaction';
import { createSpendTokensMethods, type SpendTokensMethods } from './spendTokens';
import { createPromptMethods, type PromptMethods, type PromptDeps } from './prompt';
import {
  createSkillMethods,
  partitionIssues,
  validateSkillName,
  validateSkillBody,
  validateRelativePath,
  validateSkillFrontmatter,
  getCanonicalSkillFrontmatterKey,
  normalizeSkillFrontmatterKeys,
  validateSkillDescription,
  deriveStructuredFrontmatterFields,
  inferSkillFileCategory,
  type SkillMethods,
  type SkillDeps,
  type CreateSkillInput,
  type CreateSkillResult,
  type UpdateSkillInput,
  type UpsertSkillFileInput,
  type ListSkillsByAccessParams,
  type ListSkillsByAccessResult,
  type UpdateSkillResult,
  type ValidationIssue,
  type SkillTreeNode,
  type RenameSkillNodeParams,
  type RenameSkillNodeResult,
  type DeletedSkillFileRef,
  type DeleteSkillNodeParams,
  type DeleteSkillNodeResult,
} from './skill';
import { createScheduleMethods, type ScheduleMethods } from './schedule';
import {
  createAgentQueuedTurnMethods,
  AgentQueuedTurnCapacityError,
  AgentQueuedTurnConflictError,
  AgentQueuedTurnLaneRetiredError,
  type AgentQueuedTurnMethods,
} from './queuedTurn';
import {
  createAgentTriggerDeliveryMethods,
  AgentTriggerDeliveryConflictError,
  recordAgentEventActorReceiptMetric,
  setAgentEventActorReceiptMetricObserver,
  type AgentTriggerDeliveryMethods,
  type AgentTriggerProducerLeaseStatus,
  type AgentEventActorReceiptMetric,
  type AgentEventActorReceiptStorageMetrics,
} from './triggerDelivery';
import { createSkillSyncMethods, type SkillSyncMethods } from './skillSync';
import type {
  SkillSyncStatusInput,
  SkillSyncCredentialSummary,
  UpsertSkillSyncCredentialInput,
} from './skillSync';
/* Tier 5 — Agent */
import { createAgentMethods, type AgentMethods, type AgentDeps } from './agent';
/* Config */
import { createConfigMethods, type ConfigMethods } from './config';
import {
  createMCPAuthorityMethods,
  MCPAuthorityProofError,
  MAX_MCP_AUTHORITY_TARGETS,
  createMCPAuthorityBootRevision,
  createMCPAuthorityConfigSourceRevision,
  createMCPAuthorityCredentialRevision,
  createMCPAuthorityDatabaseSourceRevision,
  digestMCPAuthorityValue,
  type MCPAuthorityMethods,
  type MCPAuthorityMethodHooks,
  type MCPAuthorityConfigSourceDocument,
  type MCPAuthorityCredentialSourceDocument,
} from './mcpAuthority';
/* Insights */
import { createInsightsMethods, type InsightsMethods } from './insights';
/* Enterprise controls */
import { createScimMethods, type ScimMethods } from './scim';
import { createEnterpriseAuditMethods, type EnterpriseAuditMethods } from './enterpriseAudit';
import { createRetentionPolicyMethods, type RetentionPolicyMethods } from './retentionPolicy';
import { createEnterprisePolicyMethods, type EnterprisePolicyMethods } from './enterprisePolicy';
import {
  createDomainVerificationMethods,
  type DomainVerificationMethods,
} from './domainVerification';
import { createComplianceExportMethods, type ComplianceExportMethods } from './complianceExport';
import { createAudioOverviewMethods, type AudioOverviewMethods } from './audioOverview';
import { createBrowserRunMethods, type BrowserRunMethods } from './browserRun';
import { createOfficeDocumentMethods, type OfficeDocumentMethods } from './officeDocument';
import { createStudyMethods, type StudyMethods } from './study';
import { createTaskMethods, type TaskMethods } from './task';

export {
  runAfterTransaction,
  RoleConflictError,
  MCPAuthorityProofError,
  MAX_MCP_AUTHORITY_TARGETS,
  DEFAULT_REFRESH_TOKEN_EXPIRY,
  DEFAULT_SESSION_EXPIRY,
  createMCPAuthorityBootRevision,
  createMCPAuthorityConfigSourceRevision,
  createMCPAuthorityCredentialRevision,
  createMCPAuthorityDatabaseSourceRevision,
  digestMCPAuthorityValue,
};
export { tokenValues, cacheTokenValues, premiumTokenValues, defaultRate, createTxMethods };
export { permissionBitSupersets };
export { CLIENT_MESSAGE_SELECT, SUBAGENT_TRANSCRIPT_SOURCE_BYTE_LIMIT };
export {
  partitionIssues,
  validateSkillName,
  validateSkillBody,
  validateRelativePath,
  validateSkillFrontmatter,
  getCanonicalSkillFrontmatterKey,
  normalizeSkillFrontmatterKeys,
  validateSkillDescription,
  deriveStructuredFrontmatterFields,
  inferSkillFileCategory,
};
export { AUDIT_SCHEMA_VERSION, MAX_AUDIT_EXPORT_ROWS, MAX_AUDIT_LOG_LIMIT, MAX_AUDIT_VERIFY_ROWS };
export { MAX_TOOL_FAVORITES };
export { AgentTriggerDeliveryConflictError };
export {
  AgentQueuedTurnCapacityError,
  AgentQueuedTurnConflictError,
  AgentQueuedTurnLaneRetiredError,
};

export type AllMethods = UserMethods &
  SessionMethods &
  TokenMethods &
  RefreshTokenBridgeMethods &
  OpenIDRefreshFlightMethods &
  RoleMethods &
  KeyMethods &
  FileMethods &
  ImageEditMethods &
  MemoryMethods &
  KnowledgeCollectionMethods &
  ToolFavoriteMethods &
  AgentCategoryMethods &
  AgentApiKeyMethods &
  OAuthClientMethods &
  WebhookMethods &
  BatchMethods &
  MCPServerMethods &
  CodeEnvironmentMethods &
  UserGroupMethods &
  AclEntryMethods &
  SystemGrantMethods &
  AuditLogMethods &
  TelemetryMethods &
  ShareMethods &
  AccessRoleMethods &
  PluginAuthMethods &
  ActionMethods &
  AssistantMethods &
  BannerMethods &
  ToolCallMethods &
  CategoriesMethods &
  PresetMethods &
  ConversationTagMethods &
  ConversationImportMethods &
  MessageMethods &
  ConversationMethods &
  ChatProjectMethods &
  ConnectorMethods &
  CollabMethods &
  OrganizationMethods &
  MembershipMethods &
  WorkspaceMethods &
  MessagePartMethods &
  AgentRunMethods &
  NotificationMethods &
  DigestLockMethods &
  ToolMethods &
  ToolVersionMethods &
  ToolPermissionMethods &
  SourceMethods &
  CitationMethods &
  ArtifactMethods &
  ArtifactVersionMethods &
  WorkflowMethods &
  WorkflowRunMethods &
  WorkflowTriggerMethods &
  WorkflowControlMethods &
  DeviceMethods &
  SubscriptionMethods &
  PushSubscriptionMethods &
  UsageRecordMethods &
  FlagOverrideMethods &
  PlanEntitlementMethods &
  EvalRunMethods &
  FeedbackMethods &
  TxMethods &
  TransactionMethods &
  SpendTokensMethods &
  PromptMethods &
  SkillMethods &
  SkillSyncMethods &
  AgentTriggerDeliveryMethods &
  AgentQueuedTurnMethods &
  ScheduleMethods &
  AgentMethods &
  ConfigMethods &
  MCPAuthorityMethods &
  InsightsMethods &
  ScimMethods &
  EnterpriseAuditMethods &
  RetentionPolicyMethods &
  EnterprisePolicyMethods &
  DomainVerificationMethods &
  ComplianceExportMethods &
  AudioOverviewMethods &
  BrowserRunMethods &
  OfficeDocumentMethods &
  StudyMethods &
  TaskMethods;

/** Dependencies injected from the api layer into createMethods */
export interface CreateMethodsDeps {
  /** Matches a model name to a canonical key. From @librechat/api. */
  matchModelName?: (model: string, endpoint?: string) => string | undefined;
  /** Finds the first key in values whose key is a substring of model. From @librechat/api. */
  findMatchingPattern?: (
    model: string,
    values: Record<string, number | Record<string, number>>,
  ) => string | undefined;
  /** Removes all ACL permissions for a resource. From PermissionService. */
  removeAllPermissions?: (params: { resourceType: string; resourceId: unknown }) => Promise<void>;
  /** Returns a cache store for the given key. From getLogStores. */
  getCache?: RoleDeps['getCache'];
  /** Recognizes agent skill IDs supplied by an external, non-database registry. */
  isExternalSkillId?: AgentDeps['isExternalSkillId'];
}

/**
 * Creates all database methods for all collections
 * @param mongoose - Mongoose instance
 * @param deps - Optional dependencies injected from the api layer
 */
export function createMethods(
  mongoose: typeof import('mongoose'),
  deps: CreateMethodsDeps = {},
): AllMethods {
  // Tier 3: tx methods need matchModelName and findMatchingPattern
  const txDeps: TxDeps = {
    matchModelName: deps.matchModelName ?? (() => undefined),
    findMatchingPattern: deps.findMatchingPattern ?? (() => undefined),
  };
  const txMethods = createTxMethods(mongoose, txDeps);

  // Tier 3: transaction methods need tx's getMultiplier/getCacheMultiplier
  const transactionMethods = createTransactionMethods(mongoose, {
    getMultiplier: txMethods.getMultiplier,
    getCacheMultiplier: txMethods.getCacheMultiplier,
  });

  // Tier 3: spendTokens methods need transaction methods
  const spendTokensMethods = createSpendTokensMethods(mongoose, {
    createTransaction: transactionMethods.createTransaction,
    createStructuredTransaction: transactionMethods.createStructuredTransaction,
  });

  const messageMethods = createMessageMethods(mongoose);

  const agentQueuedTurnMethods = createAgentQueuedTurnMethods(mongoose);
  const agentTriggerDeliveryMethods = createAgentTriggerDeliveryMethods(mongoose, {
    purgeQueuedTurnsForUser: (user) =>
      agentQueuedTurnMethods.deleteAllAgentQueuedTurnsForUser({
        user: typeof user === 'string' ? new mongoose.Types.ObjectId(user) : user,
      }),
  });

  const conversationMethods = createConversationMethods(mongoose, {
    getMessages: messageMethods.getMessages,
    deleteMessages: messageMethods.deleteMessages,
    searchMessages: messageMethods.searchMessages,
    deleteAgentQueuedTurns: async (user, conversations) => {
      /** Queued-turn ownership is ObjectId-backed. Conversation methods also
       * support synthetic/non-ObjectId owners in embedded integrations and
       * tests; those owners cannot have queued-turn rows to retire. */
      if (!mongoose.isObjectIdOrHexString(user)) {
        return;
      }
      const owner = new mongoose.Types.ObjectId(user);
      const settledAt = new Date();
      const deliveryKeys = await agentQueuedTurnMethods.prepareAgentQueuedTurnConversationDeletion({
        user: owner,
        targets: conversations,
        settledAt,
      });
      await Promise.all(
        deliveryKeys.map(async (deliveryKey) => {
          const retirement = {
            deliveryKey,
            sourceId: 'agent-queued-turn',
            reason: 'queued_turn_conversation_deleted',
            settledAt,
          };
          let retired = await agentTriggerDeliveryMethods.retireAgentTriggerDelivery(retirement);
          if (!retired) {
            /** A delivery can exhaust immediately before owner deletion wins.
             * Convert that operator-requeueable dead row into the same terminal
             * retirement receipt before removing its source record. */
            retired = await agentTriggerDeliveryMethods.retireAgentTriggerDelivery({
              ...retirement,
              onlyIfDead: true,
            });
          }
          if (!retired) {
            /** Successful and dead delivery receipts have bounded retention.
             * A source in `published` proves the delivery existed, so a missing
             * receipt after both retirement attempts is terminal absence. */
            const fenced =
              await agentQueuedTurnMethods.beginAgentQueuedTurnMissingDeliveryRetirement({
                deliveryKey,
              });
            if (fenced) {
              const delivery =
                await agentTriggerDeliveryMethods.getAgentTriggerDelivery(deliveryKey);
              if (delivery == null) {
                retired = await agentQueuedTurnMethods.markAgentQueuedTurnMissingDeliveryRetired({
                  deliveryKey,
                });
              }
            }
          }
          if (retired) {
            await agentQueuedTurnMethods.markAgentQueuedTurnDeliveryRetired({ deliveryKey });
          }
        }),
      );
      await agentQueuedTurnMethods.deletePreparedAgentQueuedTurnConversations({
        user: owner,
        targets: conversations,
      });
    },
  });

  // ACL entry methods (used internally for removeAllPermissions)
  const aclEntryMethods = createAclEntryMethods(mongoose);

  const systemGrantMethods = createSystemGrantMethods(mongoose);

  // Internal removeAllPermissions: use deleteAclEntries from aclEntryMethods
  // instead of requiring it as an external dep from PermissionService
  const removeAllPermissions =
    deps.removeAllPermissions ??
    (async ({ resourceType, resourceId }: { resourceType: string; resourceId: unknown }) => {
      await aclEntryMethods.deleteAclEntries({ resourceType, resourceId });
    });

  // Role and user-group methods with optional cache injection; user-group methods
  // are created before prompt methods so prompt methods can resolve ACL principals.
  // The membership hook is late-bound: prompt methods do not exist yet here.
  const promptAccessInvalidator: { current?: () => Promise<void> } = {};
  const roleDeps: RoleDeps = { getCache: deps.getCache };
  const userGroupDeps: UserGroupDeps = {
    getCache: deps.getCache,
    onMemberGroupsInvalidated: () => promptAccessInvalidator.current?.(),
  };
  const roleMethods = createRoleMethods(mongoose, roleDeps);
  const userGroupMethods = createUserGroupMethods(mongoose, userGroupDeps);

  const promptDeps: PromptDeps = {
    removeAllPermissions,
    getSoleOwnedResourceIds: aclEntryMethods.getSoleOwnedResourceIds,
    getCache: deps.getCache,
    getUserPrincipals: userGroupMethods.getUserPrincipals,
    findAccessibleResources: aclEntryMethods.findAccessibleResources,
    findPublicResourceIds: aclEntryMethods.findPublicResourceIds,
  };
  const promptMethods = createPromptMethods(mongoose, promptDeps);
  promptAccessInvalidator.current = promptMethods.invalidatePromptGroupAccessContext;

  const skillDeps: SkillDeps = {
    removeAllPermissions,
    getSoleOwnedResourceIds: aclEntryMethods.getSoleOwnedResourceIds,
  };
  const skillMethods = createSkillMethods(mongoose, skillDeps);

  // Tier 1: action methods (created as variable for agent dependency)
  const actionMethods = createActionMethods(mongoose);

  // Tier 5: agent methods need removeAllPermissions + getActions
  const agentDeps: AgentDeps = {
    removeAllPermissions,
    getActions: actionMethods.getActions,
    getSoleOwnedResourceIds: aclEntryMethods.getSoleOwnedResourceIds,
    isExternalSkillId: deps.isExternalSkillId,
  };
  const agentMethods = createAgentMethods(mongoose, agentDeps);
  return {
    ...createUserMethods(mongoose, { getCache: deps.getCache }),
    ...createSessionMethods(mongoose),
    ...createTokenMethods(mongoose),
    ...createRefreshTokenBridgeMethods(mongoose),
    ...createOpenIDRefreshFlightMethods(mongoose),
    ...roleMethods,
    ...createKeyMethods(mongoose),
    ...createFileMethods(mongoose),
    ...createImageEditMethods(mongoose),
    ...createMemoryMethods(mongoose),
    ...createBrandKitMethods(mongoose),
    ...createToolFavoriteMethods(mongoose),
    ...createAgentCategoryMethods(mongoose),
    ...createAgentApiKeyMethods(mongoose),
    ...createOAuthClientMethods(mongoose),
    ...createWebhookMethods(mongoose),
    ...createBatchMethods(mongoose),
    ...createMCPServerMethods(mongoose),
    ...createCodeEnvironmentMethods(mongoose),
    ...createAccessRoleMethods(mongoose),
    ...userGroupMethods,
    ...aclEntryMethods,
    ...systemGrantMethods,
    ...createAuditLogMethods(mongoose),
    ...createTelemetryMethods(mongoose),
    ...createShareMethods(mongoose),
    ...createPluginAuthMethods(mongoose),
    /* Tier 1 */
    ...actionMethods,
    ...createAssistantMethods(mongoose),
    ...createBannerMethods(mongoose),
    ...createToolCallMethods(mongoose),
    ...createCategoriesMethods(mongoose),
    ...createPresetMethods(mongoose),
    /* Tier 2 */
    ...createConversationTagMethods(mongoose),
    ...createConversationImportMethods(mongoose),
    ...messageMethods,
    ...conversationMethods,
    ...createChatProjectMethods(mongoose),
    ...createConnectorMethods(mongoose),
    ...createCollabMethods(mongoose),
    ...createIndiaRecordMethods(mongoose),
    ...createDigestLockMethods(mongoose),
    ...createKnowledgeCollectionMethods(mongoose),
    ...createOrganizationMethods(mongoose),
    ...createMembershipMethods(mongoose),
    ...createWorkspaceMethods(mongoose),
    ...createMessagePartMethods(mongoose),
    ...createAgentRunMethods(mongoose),
    ...createNotificationMethods(mongoose),
    ...createToolMethods(mongoose),
    ...createToolVersionMethods(mongoose),
    ...createToolPermissionMethods(mongoose),
    ...createSourceMethods(mongoose),
    ...createCitationMethods(mongoose),
    ...createArtifactMethods(mongoose),
    ...createArtifactVersionMethods(mongoose),
    ...createWorkflowMethods(mongoose),
    ...createWorkflowRunMethods(mongoose),
    ...createWorkflowTriggerMethods(mongoose),
    ...createWorkflowControlMethods(mongoose),
    ...createDeviceMethods(mongoose),
    ...createSubscriptionMethods(mongoose),
    ...createPushSubscriptionMethods(mongoose),
    ...createUsageRecordMethods(mongoose),
    ...createFlagOverrideMethods(mongoose),
    ...createPlanEntitlementMethods(mongoose),
    ...createEvalRunMethods(mongoose),
    ...createDeepResearchRunMethods(mongoose),
    ...createFeedbackMethods(mongoose),
    /* Tier 3 */
    ...txMethods,
    ...transactionMethods,
    ...spendTokensMethods,
    ...promptMethods,
    ...skillMethods,
    ...createSkillSyncMethods(mongoose),
    ...agentTriggerDeliveryMethods,
    ...agentQueuedTurnMethods,
    ...createScheduleMethods(mongoose),
    /* Tier 5 */
    ...agentMethods,
    /* Config */
    ...createConfigMethods(mongoose),
    /* MCP authority proofs */
    ...createMCPAuthorityMethods(mongoose),
    /* Insights */
    ...createInsightsMethods(mongoose),
    /* Enterprise controls */
    ...createScimMethods(mongoose),
    ...createEnterpriseAuditMethods(mongoose),
    ...createRetentionPolicyMethods(mongoose),
    ...createEnterprisePolicyMethods(mongoose),
    ...createDomainVerificationMethods(mongoose),
    ...createComplianceExportMethods(mongoose),
    ...createAudioOverviewMethods(mongoose),
    ...createBrowserRunMethods(mongoose),
    ...createOfficeDocumentMethods(mongoose),
    ...createStudyMethods(mongoose),
    ...createTaskMethods(mongoose),
  };
}

export type {
  UserMethods,
  SessionMethods,
  TokenMethods,
  RefreshTokenBridgeMethods,
  OpenIDRefreshFlightMethods,
  RoleMethods,
  KeyMethods,
  FileMethods,
  FileOwnerScope,
  ImageEditMethods,
  MemoryMethods,
  ToolFavoriteMethods,
  AgentCategoryMethods,
  AgentApiKeyMethods,
  OAuthClientMethods,
  WebhookMethods,
  BatchMethods,
  MCPServerMethods,
  CodeEnvironmentMethods,
  UserGroupMethods,
  AclEntryMethods,
  SystemGrantMethods,
  AuditLogMethods,
  ShareMethods,
  AccessRoleMethods,
  PluginAuthMethods,
  ActionMethods,
  AssistantMethods,
  BannerMethods,
  ToolCallMethods,
  CategoriesMethods,
  PresetMethods,
  ConversationTagMethods,
  ConversationImportMethods,
  MessageMethods,
  ParentSubagentTaskRecord,
  ParentSubagentThreadRecord,
  SubagentThreadViewMessageRecord,
  SubagentTaskResultClaim,
  BackgroundToolResultClaim,
  BackgroundToolResultRecord,
  ConversationMethods,
  AgentEventActorReconciliationStorageMetrics,
  ChatProjectMethods,
  ConnectorMethods,
  KnowledgeCollectionMethods,
  OrganizationMethods,
  MembershipMethods,
  WorkspaceMethods,
  MessagePartMethods,
  AgentRunMethods,
  NotificationMethods,
  PushSubscriptionMethods,
  ToolMethods,
  ToolVersionMethods,
  ToolPermissionMethods,
  SourceMethods,
  CitationMethods,
  ArtifactMethods,
  ArtifactVersionMethods,
  WorkflowMethods,
  WorkflowRunMethods,
  WorkflowTriggerMethods,
  WorkflowControlMethods,
  DeviceMethods,
  SubscriptionMethods,
  UsageRecordMethods,
  FlagOverrideMethods,
  PlanEntitlementMethods,
  EvalRunMethods,
  DeepResearchRunMethods,
  FeedbackMethods,
  TxMethods,
  TransactionMethods,
  SpendTokensMethods,
  PromptMethods,
  SkillMethods,
  SkillDeps,
  CreateSkillInput,
  CreateSkillResult,
  UpdateSkillInput,
  UpsertSkillFileInput,
  ListSkillsByAccessParams,
  ListSkillsByAccessResult,
  UpdateSkillResult,
  ValidationIssue,
  SkillTreeNode,
  RenameSkillNodeParams,
  RenameSkillNodeResult,
  DeletedSkillFileRef,
  DeleteSkillNodeParams,
  DeleteSkillNodeResult,
  SkillSyncStatusInput,
  SkillSyncCredentialSummary,
  UpsertSkillSyncCredentialInput,
  SkillSyncMethods,
  AgentTriggerDeliveryMethods,
  AgentQueuedTurnMethods,
  AgentTriggerProducerLeaseStatus,
  AgentEventActorReceiptMetric,
  AgentEventActorReceiptStorageMetrics,
  ScheduleMethods,
  AgentMethods,
  ConfigMethods,
  MCPAuthorityMethods,
  MCPAuthorityMethodHooks,
  MCPAuthorityConfigSourceDocument,
  MCPAuthorityCredentialSourceDocument,
  InsightsMethods,
  ScimMethods,
  EnterpriseAuditMethods,
  RetentionPolicyMethods,
  EnterprisePolicyMethods,
  DomainVerificationMethods,
  ComplianceExportMethods,
  AudioOverviewMethods,
  BrowserRunMethods,
  OfficeDocumentMethods,
  StudyMethods,
  TaskMethods,
};

export { recordAgentEventActorReceiptMetric, setAgentEventActorReceiptMetricObserver };
export {
  ORGANIZATION_SLUG_MAX_LENGTH,
  slugifyOrganizationName,
  WORKSPACE_SLUG_MAX_LENGTH,
  slugifyWorkspaceName,
  AGENT_RUN_LIST_DEFAULT_LIMIT,
  AGENT_RUN_LIST_MAX_LIMIT,
  EVAL_RUN_LIST_DEFAULT_LIMIT,
  EVAL_RUN_LIST_MAX_LIMIT,
  NOTIFICATION_LIST_DEFAULT_LIMIT,
  NOTIFICATION_LIST_MAX_LIMIT,
  TOOL_NAME_MAX_LENGTH,
  TOOL_VERSION_LIST_MAX_LIMIT,
  SOURCE_LIST_DEFAULT_LIMIT,
  SOURCE_LIST_MAX_LIMIT,
  ARTIFACT_LIST_DEFAULT_LIMIT,
  ARTIFACT_LIST_MAX_LIMIT,
  ARTIFACT_VERSION_LIST_MAX_LIMIT,
  WORKFLOW_SLUG_MAX_LENGTH,
  slugifyWorkflowName,
  WORKFLOW_RUN_LIST_DEFAULT_LIMIT,
  WORKFLOW_RUN_LIST_MAX_LIMIT,
  WORKFLOW_TRIGGER_LIST_DEFAULT_LIMIT,
  WORKFLOW_TRIGGER_LIST_MAX_LIMIT,
  WORKFLOW_TRIGGER_DUE_MAX_LIMIT,
  WORKFLOW_CONTROL_LIST_DEFAULT_LIMIT,
  WORKFLOW_CONTROL_LIST_MAX_LIMIT,
};
