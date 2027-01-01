import { createDailyBriefModel, createDailyBriefPreferenceModel, createTaskModel } from './task';
import { createAgentQueuedTurnModel, createAgentQueuedTurnSequenceModel } from './queuedTurn';
import { createAgentTriggerLaneSequenceModel } from './triggerLaneSequence';
import { createScheduleModel, createScheduleRunModel } from './schedule';
import { createSkillSyncCredentialModel } from './skillSyncCredential';
import { createOpenIDRefreshFlightModel } from './openidRefreshFlight';
import { createKnowledgeCollectionModel } from './knowledgeCollection';
import { createStudySessionModel, createStudySetModel } from './study';
import { createBillingWebhookEventModel } from './billingWebhookEvent';
import { createAgentTriggerUserPurgeModel } from './triggerUserPurge';
import { createWorkflowApprovalAuditModel } from './workflowApproval';
import { createRefreshTokenBridgeModel } from './refreshTokenBridge';
import { createAgentTriggerDeliveryModel } from './triggerDelivery';
import { createPushSubscriptionModel } from './pushSubscription';
import { createWorkflowTriggerModel } from './workflowTrigger';
import { createWorkflowControlModel } from './workflowControl';
import { createArtifactVersionModel } from './artifactVersion';
import { createSkillSyncStatusModel } from './skillSyncStatus';
import { createConversationTagModel } from './conversationTag';
import { createCodeEnvironmentModel } from './codeEnvironment';
import { createPlanEntitlementModel } from './planEntitlement';
import { createDeepResearchRunModel } from './deepResearchRun';
import { createToolPermissionModel } from './toolPermission';
import { createBillingPaymentModel } from './billingPayment';
import { createOfficeDocumentModel } from './officeDocument';
import { createTelemetryEventModel } from './telemetryEvent';
import { createAudioOverviewModel } from './audioOverview';
import { createAgentCategoryModel } from './agentCategory';
import { createOrganizationModel } from './organization';
import { createNotificationModel } from './notification';
import { createSubscriptionModel } from './subscription';
import { createFlagOverrideModel } from './flagOverride';
import { createToolVersionModel } from './toolVersion';
import { createWorkflowRunModel } from './workflowRun';
import { createUsageRecordModel } from './usageRecord';
import { createChatProjectModel } from './chatProject';
import { createAgentApiKeyModel } from './agentApiKey';
import { createOAuthClientModel } from './oauthClient';
import { createTransactionModel } from './transaction';
import { createPromptGroupModel } from './promptGroup';
import { createSystemGrantModel } from './systemGrant';
import { createMessagePartModel } from './messagePart';
import { ensureEnterpriseModels } from './enterprise';
import { createBrowserRunModel } from './browserRun';
import { createPluginAuthModel } from './pluginAuth';
import { createSharedLinkModel } from './sharedLink';
import { createAccessRoleModel } from './accessRole';
import { createToolFavoriteModel } from './favorite';
import { createMembershipModel } from './membership';
import { createConnectorModel } from './connector';
import { createMCPServerModel } from './mcpServer';
import { createAssistantModel } from './assistant';
import { createSkillFileModel } from './skillFile';
import { createWorkspaceModel } from './workspace';
import { createConversationModel } from './convo';
import { createFeedbackModel } from './feedback';
import { createWorkflowModel } from './workflow';
import { createArtifactModel } from './artifact';
import { createCitationModel } from './citation';
import { createToolCallModel } from './toolCall';
import { createAclEntryModel } from './aclEntry';
import { createAuditLogModel } from './auditLog';
import { createAgentRunModel } from './agentRun';
import { createBrandKitModel } from './brandKit';
import { createEvalRunModel } from './evalRun';
import { createSessionModel } from './session';
import { createBalanceModel } from './balance';
import { createMessageModel } from './message';
import { createDeviceModel } from './device';
import { createSourceModel } from './source';
import { createActionModel } from './action';
import { createBannerModel } from './banner';
import { createPresetModel } from './preset';
import { createPromptModel } from './prompt';
import { createMemoryModel } from './memory';
import { createConfigModel } from './config';
import { createTokenModel } from './token';
import { createAgentModel } from './agent';
import { createSkillModel } from './skill';
import { createGroupModel } from './group';
import { createToolModel } from './tool';
import { createUserModel } from './user';
import { createRoleModel } from './role';
import { createFileModel } from './file';
import { createKeyModel } from './key';
import logger from '~/config/winston';

/**
 * Creates all database models for all collections
 */
export function createModels(mongoose: typeof import('mongoose')): {
  User: ReturnType<typeof createUserModel>;
  Token: ReturnType<typeof createTokenModel>;
  Session: ReturnType<typeof createSessionModel>;
  Balance: ReturnType<typeof createBalanceModel>;
  Conversation: ReturnType<typeof createConversationModel>;
  ChatProject: ReturnType<typeof createChatProjectModel>;
  CodeEnvironment: ReturnType<typeof createCodeEnvironmentModel>;
  Message: ReturnType<typeof createMessageModel>;
  Agent: ReturnType<typeof createAgentModel>;
  AgentApiKey: ReturnType<typeof createAgentApiKeyModel>;
  OAuthClient: ReturnType<typeof createOAuthClientModel>;
  AgentCategory: ReturnType<typeof createAgentCategoryModel>;
  MCPServer: ReturnType<typeof createMCPServerModel>;
  Role: ReturnType<typeof createRoleModel>;
  Action: ReturnType<typeof createActionModel>;
  Assistant: ReturnType<typeof createAssistantModel>;
  File: ReturnType<typeof createFileModel>;
  Banner: ReturnType<typeof createBannerModel>;
  Key: ReturnType<typeof createKeyModel>;
  PluginAuth: ReturnType<typeof createPluginAuthModel>;
  Transaction: ReturnType<typeof createTransactionModel>;
  Preset: ReturnType<typeof createPresetModel>;
  Prompt: ReturnType<typeof createPromptModel>;
  PromptGroup: ReturnType<typeof createPromptGroupModel>;
  Skill: ReturnType<typeof createSkillModel>;
  SkillFile: ReturnType<typeof createSkillFileModel>;
  SkillSyncCredential: ReturnType<typeof createSkillSyncCredentialModel>;
  SkillSyncStatus: ReturnType<typeof createSkillSyncStatusModel>;
  ConversationTag: ReturnType<typeof createConversationTagModel>;
  SharedLink: ReturnType<typeof createSharedLinkModel>;
  ToolCall: ReturnType<typeof createToolCallModel>;
  MemoryEntry: ReturnType<typeof createMemoryModel>;
  BrandKit: ReturnType<typeof createBrandKitModel>;
  PushSubscription: ReturnType<typeof createPushSubscriptionModel>;
  KnowledgeCollection: ReturnType<typeof createKnowledgeCollectionModel>;
  ToolFavorite: ReturnType<typeof createToolFavoriteModel>;
  AccessRole: ReturnType<typeof createAccessRoleModel>;
  AclEntry: ReturnType<typeof createAclEntryModel>;
  SystemGrant: ReturnType<typeof createSystemGrantModel>;
  AuditLog: ReturnType<typeof createAuditLogModel>;
  Group: ReturnType<typeof createGroupModel>;
  Config: ReturnType<typeof createConfigModel>;
  AgentTriggerDelivery: ReturnType<typeof createAgentTriggerDeliveryModel>;
  AgentTriggerLaneSequence: ReturnType<typeof createAgentTriggerLaneSequenceModel>;
  AgentTriggerUserPurge: ReturnType<typeof createAgentTriggerUserPurgeModel>;
  AgentQueuedTurn: ReturnType<typeof createAgentQueuedTurnModel>;
  AgentQueuedTurnSequence: ReturnType<typeof createAgentQueuedTurnSequenceModel>;
  Schedule: ReturnType<typeof createScheduleModel>;
  ScheduleRun: ReturnType<typeof createScheduleRunModel>;
  RefreshTokenBridge: ReturnType<typeof createRefreshTokenBridgeModel>;
  OpenIDRefreshFlight: ReturnType<typeof createOpenIDRefreshFlightModel>;
  Organization: ReturnType<typeof createOrganizationModel>;
  Membership: ReturnType<typeof createMembershipModel>;
  Workspace: ReturnType<typeof createWorkspaceModel>;
  MessagePart: ReturnType<typeof createMessagePartModel>;
  AgentRun: ReturnType<typeof createAgentRunModel>;
  Notification: ReturnType<typeof createNotificationModel>;
  Tool: ReturnType<typeof createToolModel>;
  ToolVersion: ReturnType<typeof createToolVersionModel>;
  ToolPermission: ReturnType<typeof createToolPermissionModel>;
  Source: ReturnType<typeof createSourceModel>;
  Citation: ReturnType<typeof createCitationModel>;
  Artifact: ReturnType<typeof createArtifactModel>;
  ArtifactVersion: ReturnType<typeof createArtifactVersionModel>;
  Workflow: ReturnType<typeof createWorkflowModel>;
  WorkflowRun: ReturnType<typeof createWorkflowRunModel>;
  WorkflowApprovalAudit: ReturnType<typeof createWorkflowApprovalAuditModel>;
  WorkflowTrigger: ReturnType<typeof createWorkflowTriggerModel>;
  WorkflowControl: ReturnType<typeof createWorkflowControlModel>;
  Device: ReturnType<typeof createDeviceModel>;
  Subscription: ReturnType<typeof createSubscriptionModel>;
  UsageRecord: ReturnType<typeof createUsageRecordModel>;
  TelemetryEvent: ReturnType<typeof createTelemetryEventModel>;
  FlagOverride: ReturnType<typeof createFlagOverrideModel>;
  PlanEntitlement: ReturnType<typeof createPlanEntitlementModel>;
  EvalRun: ReturnType<typeof createEvalRunModel>;
  DeepResearchRun: ReturnType<typeof createDeepResearchRunModel>;
  Feedback: ReturnType<typeof createFeedbackModel>;
  BillingPayment: ReturnType<typeof createBillingPaymentModel>;
  BillingWebhookEvent: ReturnType<typeof createBillingWebhookEventModel>;
  AudioOverview: ReturnType<typeof createAudioOverviewModel>;
  BrowserRun: ReturnType<typeof createBrowserRunModel>;
  Connector: ReturnType<typeof createConnectorModel>;
  OfficeDocument: ReturnType<typeof createOfficeDocumentModel>;
  StudySet: ReturnType<typeof createStudySetModel>;
  StudySession: ReturnType<typeof createStudySessionModel>;
  Task: ReturnType<typeof createTaskModel>;
  DailyBrief: ReturnType<typeof createDailyBriefModel>;
  DailyBriefPreference: ReturnType<typeof createDailyBriefPreferenceModel>;
} {
  const models = {
    User: createUserModel(mongoose),
    Token: createTokenModel(mongoose),
    Session: createSessionModel(mongoose),
    Balance: createBalanceModel(mongoose),
    Conversation: createConversationModel(mongoose),
    ChatProject: createChatProjectModel(mongoose),
    CodeEnvironment: createCodeEnvironmentModel(mongoose),
    Message: createMessageModel(mongoose),
    Agent: createAgentModel(mongoose),
    AgentApiKey: createAgentApiKeyModel(mongoose),
    OAuthClient: createOAuthClientModel(mongoose),
    AgentCategory: createAgentCategoryModel(mongoose),
    MCPServer: createMCPServerModel(mongoose),
    Role: createRoleModel(mongoose),
    Action: createActionModel(mongoose),
    Assistant: createAssistantModel(mongoose),
    File: createFileModel(mongoose),
    Banner: createBannerModel(mongoose),
    Key: createKeyModel(mongoose),
    PluginAuth: createPluginAuthModel(mongoose),
    Transaction: createTransactionModel(mongoose),
    Preset: createPresetModel(mongoose),
    Prompt: createPromptModel(mongoose),
    PromptGroup: createPromptGroupModel(mongoose),
    Skill: createSkillModel(mongoose),
    SkillFile: createSkillFileModel(mongoose),
    SkillSyncCredential: createSkillSyncCredentialModel(mongoose),
    SkillSyncStatus: createSkillSyncStatusModel(mongoose),
    ConversationTag: createConversationTagModel(mongoose),
    SharedLink: createSharedLinkModel(mongoose),
    ToolCall: createToolCallModel(mongoose),
    MemoryEntry: createMemoryModel(mongoose),
    BrandKit: createBrandKitModel(mongoose),
    PushSubscription: createPushSubscriptionModel(mongoose),
    KnowledgeCollection: createKnowledgeCollectionModel(mongoose),
    ToolFavorite: createToolFavoriteModel(mongoose),
    AccessRole: createAccessRoleModel(mongoose),
    AclEntry: createAclEntryModel(mongoose),
    SystemGrant: createSystemGrantModel(mongoose),
    AuditLog: createAuditLogModel(mongoose),
    Group: createGroupModel(mongoose),
    Config: createConfigModel(mongoose),
    AgentTriggerDelivery: createAgentTriggerDeliveryModel(mongoose),
    AgentTriggerLaneSequence: createAgentTriggerLaneSequenceModel(mongoose),
    AgentTriggerUserPurge: createAgentTriggerUserPurgeModel(mongoose),
    AgentQueuedTurn: createAgentQueuedTurnModel(mongoose),
    AgentQueuedTurnSequence: createAgentQueuedTurnSequenceModel(mongoose),
    Schedule: createScheduleModel(mongoose),
    ScheduleRun: createScheduleRunModel(mongoose),
    RefreshTokenBridge: createRefreshTokenBridgeModel(mongoose),
    OpenIDRefreshFlight: createOpenIDRefreshFlightModel(mongoose),
    Organization: createOrganizationModel(mongoose),
    Membership: createMembershipModel(mongoose),
    Workspace: createWorkspaceModel(mongoose),
    MessagePart: createMessagePartModel(mongoose),
    AgentRun: createAgentRunModel(mongoose),
    Notification: createNotificationModel(mongoose),
    Tool: createToolModel(mongoose),
    ToolVersion: createToolVersionModel(mongoose),
    ToolPermission: createToolPermissionModel(mongoose),
    Source: createSourceModel(mongoose),
    Citation: createCitationModel(mongoose),
    Artifact: createArtifactModel(mongoose),
    ArtifactVersion: createArtifactVersionModel(mongoose),
    Workflow: createWorkflowModel(mongoose),
    WorkflowRun: createWorkflowRunModel(mongoose),
    WorkflowApprovalAudit: createWorkflowApprovalAuditModel(mongoose),
    WorkflowTrigger: createWorkflowTriggerModel(mongoose),
    WorkflowControl: createWorkflowControlModel(mongoose),
    Device: createDeviceModel(mongoose),
    Subscription: createSubscriptionModel(mongoose),
    UsageRecord: createUsageRecordModel(mongoose),
    TelemetryEvent: createTelemetryEventModel(mongoose),
    FlagOverride: createFlagOverrideModel(mongoose),
    PlanEntitlement: createPlanEntitlementModel(mongoose),
    EvalRun: createEvalRunModel(mongoose),
    DeepResearchRun: createDeepResearchRunModel(mongoose),
    Feedback: createFeedbackModel(mongoose),
    BillingPayment: createBillingPaymentModel(mongoose),
    BillingWebhookEvent: createBillingWebhookEventModel(mongoose),
    AudioOverview: createAudioOverviewModel(mongoose),
    BrowserRun: createBrowserRunModel(mongoose),
    Connector: createConnectorModel(mongoose),
    OfficeDocument: createOfficeDocumentModel(mongoose),
    StudySet: createStudySetModel(mongoose),
    StudySession: createStudySessionModel(mongoose),
    Task: createTaskModel(mongoose),
    DailyBrief: createDailyBriefModel(mongoose),
    DailyBriefPreference: createDailyBriefPreferenceModel(mongoose),
  };
  ensureEnterpriseModels(mongoose);
  /**
   * Background index builds fail silently unless an 'index' listener is
   * attached (e.g. Amazon DocumentDB <5.0 rejecting partialFilterExpression),
   * leaving unique constraints unenforced with no trace in the logs.
   */
  for (const model of Object.values(models)) {
    if (model.listenerCount('index') === 0) {
      model.on('index', (error?: Error) => {
        if (error) {
          logger.error(`Index build failed for "${model.modelName}": ${error.message}`);
        }
      });
    }
  }
  return models;
}
