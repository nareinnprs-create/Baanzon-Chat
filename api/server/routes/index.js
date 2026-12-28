const accessPermissions = require('./accessPermissions');
const assistants = require('./assistants');
const categories = require('./categories');
const adminAuth = require('./admin/auth');
const adminConfig = require('./admin/config');
const adminCodeEnvironments = require('./admin/code');
const codeEnvironments = require('./code-environments');
const codingAgent = require('./codingAgent');
const adminLangfuse = require('./admin/langfuse');
const adminGrants = require('./admin/grants');
const adminGroups = require('./admin/groups');
const adminRoles = require('./admin/roles');
const adminSkills = require('./admin/skills');
const adminUsers = require('./admin/users');
const adminProviders = require('./admin/providers');
const adminAuditLog = require('./admin/audit');
const adminUsage = require('./admin/usage');
const adminStatus = require('./admin/status');
const adminTelemetry = require('./admin/telemetry');
const images = require('./images');
const brandKit = require('./brandKit');
const endpoints = require('./endpoints');
const staticRoute = require('./static');
const messages = require('./messages');
const memories = require('./memories');
const knowledge = require('./knowledge');
const notifications = require('./notifications');
const push = require('./push');
const usageRecords = require('./usage-records');
const usage = require('./usage');
const feedback = require('./feedback');
const workflows = require('./workflows');
const presets = require('./presets');
const projects = require('./projects');
const deepResearch = require('./deepResearch');
const diya = require('./diya');
const flags = require('./flags');
const billing = require('./billing');
const billingPayments = require('./billing-payments');
const billingPlay = require('./billing-play');
const billingStudent = require('./billing-student');
const imagesGenerate = require('./images-generate');
const luckyDraw = require('./luckyDraw');
const adminLuckyDraw = require('./admin/luckyDraw');
const voice = require('./voice');
const evals = require('./evals');
const trust = require('./trust');
const searchAll = require('./search-all');
const devices = require('./devices');
const artifacts = require('./artifacts');
const datalab = require('./datalab');
const agentRatings = require('./agentRatings');
const agentBlocks = require('./agentBlocks');
const organizations = require('./organizations');
const workspaces = require('./workspaces');
const prompts = require('./prompts');
const rewrite = require('./rewrite');
const recall = require('./recall');
const schedules = require('./schedules');
const skills = require('./skills');
const balance = require('./balance');
const actions = require('./actions');
const apiKeys = require('./apiKeys');
const banner = require('./banner');
const search = require('./search');
const models = require('./models');
const convos = require('./convos');
const config = require('./config');
const agents = require('./agents');
const roles = require('./roles');
const oauth = require('./oauth');
const files = require('./files');
const share = require('./share');
const tags = require('./tags');
const auth = require('./auth');
const keys = require('./keys');
const user = require('./user');
const mcp = require('./mcp');
const rum = require('./rum');
const insights = require('./insights');
const opsSummary = require('./opsSummary');
const opsAction = require('./opsAction');
const connectors = require('./connectors');
const study = require('./study');
const voiceLive = require('./voice-live');
const audioOverviews = require('./audioOverviews');
const personalization = require('./personalization');
const tasks = require('./tasks');
const collab = require('./collab');
const browserAgent = require('./browserAgent');
const enterprise = require('./enterprise');
const adminEnterprise = require('./admin/enterprise');
const publicApi = require('./publicApi');
const office = require('./office');
const imageEdit = require('./imageEdit');
const chatFirst = require('./chatFirst');
const indiaCore = require('./india/core');
const indiaCommerce = require('./india/commerce');
const indiaStudent = require('./india/student');
const indiaResearch = require('./india/research');
const indiaBusiness = require('./india/business');
const indiaMarketplace = require('./india/marketplace');

module.exports = {
  insights,
  opsSummary,
  opsAction,
  rum,
  mcp,
  auth,
  adminAuth,
  adminConfig,
  adminCodeEnvironments,
  codeEnvironments,
  codingAgent,
  adminLangfuse,
  adminGrants,
  adminGroups,
  adminRoles,
  adminSkills,
  adminUsers,
  adminProviders,
  adminAuditLog,
  adminUsage,
  adminStatus,
  adminTelemetry,
  keys,
  apiKeys,
  user,
  tags,
  roles,
  oauth,
  files,
  share,
  banner,
  agents,
  convos,
  search,
  config,
  models,
  prompts,
  rewrite,
  recall,
  projects,
  deepResearch,
  diya,
  flags,
  billing,
  billingPayments,
  billingPlay,
  billingStudent,
  imagesGenerate,
  luckyDraw,
  adminLuckyDraw,
  voice,
  evals,
  trust,
  searchAll,
  organizations,
  workspaces,
  schedules,
  skills,
  actions,
  presets,
  balance,
  messages,
  memories,
  knowledge,
  notifications,
  push,
  devices,
  artifacts,
  datalab,
  agentRatings,
  agentBlocks,
  usageRecords,
  usage,
  feedback,
  workflows,
  images,
  brandKit,
  endpoints,
  assistants,
  categories,
  staticRoute,
  accessPermissions,
  connectors,
  study,
  voiceLive,
  audioOverviews,
  personalization,
  tasks,
  collab,
  browserAgent,
  enterprise,
  adminEnterprise,
  publicApi,
  office,
  imageEdit,
  chatFirst,
  indiaCore,
  indiaCommerce,
  indiaStudent,
  indiaResearch,
  indiaBusiness,
  indiaMarketplace,
};
