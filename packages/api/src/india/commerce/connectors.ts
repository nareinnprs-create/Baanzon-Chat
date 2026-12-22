import { CommerceError, hydrateRecord, requireString, type IndiaStore } from './errors';

export type ConnectorCategory =
  | 'identity'
  | 'education'
  | 'accounting'
  | 'payments'
  | 'logistics'
  | 'messaging';

export type IndiaConnectorAuthMode = 'oauth' | 'api_key' | 'token' | 'webhook';

export interface ConnectorOperation {
  id: string;
  name: string;
  description: string;
}

export interface IndiaConnectorDefinition {
  id: string;
  name: string;
  category: ConnectorCategory;
  authMode: IndiaConnectorAuthMode;
  envKeys: string[];
  operations: ConnectorOperation[];
  description: string;
}

function op(id: string, name: string, description: string): ConnectorOperation {
  return { id, name, description };
}

export const INDIA_CONNECTORS: IndiaConnectorDefinition[] = [
  {
    id: 'digilocker',
    name: 'DigiLocker',
    category: 'identity',
    authMode: 'oauth',
    envKeys: ['DIGILOCKER_CLIENT_ID', 'DIGILOCKER_CLIENT_SECRET'],
    operations: [
      op('list_documents', 'List documents', 'List issued documents linked to DigiLocker'),
      op('fetch_document', 'Fetch document', 'Download an issued document by URI'),
      op('verify_aadhaar', 'Verify Aadhaar', 'Verify identity details via DigiLocker'),
    ],
    description: 'Fetch and verify Indian government-issued documents from DigiLocker.',
  },
  {
    id: 'abc',
    name: 'Academic Bank of Credits (ABC)',
    category: 'education',
    authMode: 'api_key',
    envKeys: ['ABC_API_KEY', 'ABC_API_URL'],
    operations: [
      op('get_credits', 'Get credits', 'Fetch academic credits for a learner'),
      op('link_learner', 'Link learner', 'Link an APAAR/ABC learner ID'),
    ],
    description: 'Access Academic Bank of Credits records for Indian learners.',
  },
  {
    id: 'nptel',
    name: 'NPTEL',
    category: 'education',
    authMode: 'api_key',
    envKeys: ['NPTEL_API_KEY'],
    operations: [
      op('search_courses', 'Search courses', 'Search NPTEL courses and schedules'),
      op('get_certificate', 'Get certificate', 'Fetch NPTEL certificate details'),
    ],
    description: 'Discover NPTEL courses and verified certificates.',
  },
  {
    id: 'swayam',
    name: 'SWAYAM',
    category: 'education',
    authMode: 'api_key',
    envKeys: ['SWAYAM_API_KEY'],
    operations: [
      op('search_courses', 'Search courses', 'Search SWAYAM courses'),
      op('get_enrollment', 'Get enrollment', 'Fetch a learner enrollment status'),
    ],
    description: 'Search SWAYAM courses and enrollment records.',
  },
  {
    id: 'tally',
    name: 'Tally',
    category: 'accounting',
    authMode: 'api_key',
    envKeys: ['TALLY_API_URL', 'TALLY_COMPANY'],
    operations: [
      op('sync_ledgers', 'Sync ledgers', 'Pull ledger masters from Tally'),
      op('push_invoice', 'Push invoice', 'Push a GST invoice voucher to Tally'),
      op('get_trial_balance', 'Get trial balance', 'Fetch trial balance from Tally'),
    ],
    description: 'Sync invoices and ledgers with Tally accounting.',
  },
  {
    id: 'zoho',
    name: 'Zoho Books',
    category: 'accounting',
    authMode: 'oauth',
    envKeys: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET'],
    operations: [
      op('list_invoices', 'List invoices', 'List Zoho Books invoices'),
      op('create_invoice', 'Create invoice', 'Create an invoice in Zoho Books'),
      op('list_contacts', 'List contacts', 'List customers from Zoho Books'),
    ],
    description: 'Connect Zoho Books for invoicing and accounting.',
  },
  {
    id: 'razorpay',
    name: 'Razorpay',
    category: 'payments',
    authMode: 'api_key',
    envKeys: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
    operations: [
      op('create_payment_link', 'Create payment link', 'Create a Razorpay payment link'),
      op('verify_payment', 'Verify payment', 'Verify a Razorpay payment'),
      op('list_payments', 'List payments', 'List recent Razorpay payments'),
    ],
    description: 'Collect UPI and card payments through Razorpay.',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    category: 'payments',
    authMode: 'api_key',
    envKeys: ['PHONEPE_MERCHANT_ID', 'PHONEPE_SALT_KEY'],
    operations: [
      op('create_order', 'Create order', 'Create a PhonePe payment order'),
      op('check_status', 'Check status', 'Check PhonePe order status'),
    ],
    description: 'Accept PhonePe UPI payments.',
  },
  {
    id: 'paytm',
    name: 'Paytm',
    category: 'payments',
    authMode: 'api_key',
    envKeys: ['PAYTM_MID', 'PAYTM_MERCHANT_KEY'],
    operations: [
      op('create_order', 'Create order', 'Create a Paytm payment order'),
      op('check_status', 'Check status', 'Check Paytm order status'),
    ],
    description: 'Accept Paytm wallet and UPI payments.',
  },
  {
    id: 'shiprocket',
    name: 'Shiprocket',
    category: 'logistics',
    authMode: 'api_key',
    envKeys: ['SHIPROCKET_EMAIL', 'SHIPROCKET_PASSWORD'],
    operations: [
      op('create_shipment', 'Create shipment', 'Create a Shiprocket shipment'),
      op('track_shipment', 'Track shipment', 'Track a Shiprocket shipment'),
      op('serviceability', 'Check serviceability', 'Check pincode serviceability'),
    ],
    description: 'Ship orders across India with Shiprocket.',
  },
  {
    id: 'delhivery',
    name: 'Delhivery',
    category: 'logistics',
    authMode: 'api_key',
    envKeys: ['DELHIVERY_API_TOKEN'],
    operations: [
      op('create_shipment', 'Create shipment', 'Create a Delhivery shipment'),
      op('track_shipment', 'Track shipment', 'Track a Delhivery waybill'),
      op('serviceability', 'Check serviceability', 'Check pincode serviceability'),
    ],
    description: 'Ship orders across India with Delhivery.',
  },
  {
    id: 'whatsapp-business',
    name: 'WhatsApp Business',
    category: 'messaging',
    authMode: 'token',
    envKeys: ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
    operations: [
      op('send_message', 'Send message', 'Send a WhatsApp Business message'),
      op('send_template', 'Send template', 'Send an approved WhatsApp template'),
      op('get_status', 'Get status', 'Check WhatsApp Business phone status'),
    ],
    description: 'Send customer updates and reminders via WhatsApp Business.',
  },
  {
    id: 'telegram',
    name: 'Telegram Bot',
    category: 'messaging',
    authMode: 'token',
    envKeys: ['TELEGRAM_BOT_TOKEN'],
    operations: [
      op('send_message', 'Send message', 'Send a Telegram message'),
      op('get_updates', 'Get updates', 'Fetch recent Telegram bot updates'),
    ],
    description: 'Send notifications and reminders through a Telegram bot.',
  },
];

export type ConnectorMode = 'live' | 'mock' | 'unconfigured';

export interface ConnectorStatus {
  provider: string;
  name: string;
  category: ConnectorCategory;
  authMode: IndiaConnectorAuthMode;
  envKeys: string[];
  operations: ConnectorOperation[];
  description: string;
  configured: boolean;
  missingEnvKeys: string[];
  mode: ConnectorMode;
  connected: boolean;
  connectionId: string | null;
  connectedAt: string | null;
}

export interface IndiaConnectorConnection {
  id: string;
  provider: string;
  providerName: string;
  status: 'connected' | 'disconnected';
  mode: ConnectorMode;
  accountLabel: string | null;
  connectedAt: string | null;
  disconnectedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

function findConnector(providerId: string): IndiaConnectorDefinition {
  const provider = requireString(providerId, 'provider', { maxLength: 60 }).toLowerCase();
  const connector = INDIA_CONNECTORS.find((item) => item.id === provider);
  if (!connector) {
    throw new CommerceError(404, `Unknown connector provider: ${provider}`);
  }
  return connector;
}

function envValue(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function getConnectorEnvState(
  connector: IndiaConnectorDefinition,
  env: NodeJS.ProcessEnv = process.env,
): { configured: boolean; missingEnvKeys: string[]; mode: ConnectorMode } {
  const missingEnvKeys = connector.envKeys.filter((key) => !envValue(env, key));
  const configured = missingEnvKeys.length === 0;
  const mode: ConnectorMode = configured
    ? 'live'
    : env.NODE_ENV === 'production'
      ? 'unconfigured'
      : 'mock';
  return { configured, missingEnvKeys, mode };
}

function toConnection(record: {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}): IndiaConnectorConnection {
  return hydrateRecord<IndiaConnectorConnection>(record);
}

async function findConnection(
  db: IndiaStore,
  userId: string,
  providerId: string,
): Promise<IndiaConnectorConnection | null> {
  const records = await db.listIndiaRecords(userId, 'india_connector_connection', {
    limit: 200,
    filter: { provider: providerId },
  });
  const active = records.find((record) => record.data?.status === 'connected') ?? records[0];
  return active ? toConnection(active) : null;
}

function buildStatus(
  connector: IndiaConnectorDefinition,
  env: NodeJS.ProcessEnv,
  connection: IndiaConnectorConnection | null,
): ConnectorStatus {
  const state = getConnectorEnvState(connector, env);
  return {
    provider: connector.id,
    name: connector.name,
    category: connector.category,
    authMode: connector.authMode,
    envKeys: connector.envKeys,
    operations: connector.operations,
    description: connector.description,
    configured: state.configured,
    missingEnvKeys: state.missingEnvKeys,
    mode: state.mode,
    connected: connection?.status === 'connected',
    connectionId: connection?.id ?? null,
    connectedAt: connection?.status === 'connected' ? connection.connectedAt : null,
  };
}

export async function listIndiaConnectors(params: {
  db: IndiaStore;
  userId: string;
  env?: NodeJS.ProcessEnv;
}): Promise<{ connectors: ConnectorStatus[] }> {
  const env = params.env ?? process.env;
  const records = await params.db.listIndiaRecords(params.userId, 'india_connector_connection', {
    limit: 200,
  });
  const connections = records.map(toConnection);
  const connectors = INDIA_CONNECTORS.map((connector) => {
    const connection =
      connections.find((item) => item.provider === connector.id && item.status === 'connected') ??
      connections.find((item) => item.provider === connector.id) ??
      null;
    return buildStatus(connector, env, connection);
  });
  return { connectors };
}

export async function getIndiaConnectorStatus(params: {
  db: IndiaStore;
  userId: string;
  providerId: string;
  env?: NodeJS.ProcessEnv;
}): Promise<{ connector: ConnectorStatus }> {
  const env = params.env ?? process.env;
  const connector = findConnector(params.providerId);
  const connection = await findConnection(params.db, params.userId, connector.id);
  return { connector: buildStatus(connector, env, connection) };
}

export async function connectIndiaConnector(params: {
  db: IndiaStore;
  userId: string;
  providerId: string;
  body?: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<{
  ok: true;
  connector: ConnectorStatus;
  connection: IndiaConnectorConnection;
  configured: boolean;
  mode: ConnectorMode;
}> {
  const env = params.env ?? process.env;
  const now = params.now ?? new Date();
  const connector = findConnector(params.providerId);
  const state = getConnectorEnvState(connector, env);
  if (state.mode === 'unconfigured') {
    throw new CommerceError(
      503,
      `${connector.name} is not configured. Set ${state.missingEnvKeys.join(', ')} on the server.`,
    );
  }
  if (state.mode === 'live') {
    throw new CommerceError(
      501,
      `Live ${connector.name} connection flow is not available in this build`,
    );
  }

  const accountLabel =
    typeof params.body?.accountLabel === 'string' && params.body.accountLabel.trim()
      ? params.body.accountLabel.trim().slice(0, 120)
      : `Mock ${connector.name}`;
  const existing = await findConnection(params.db, params.userId, connector.id);
  const data: Record<string, unknown> = {
    provider: connector.id,
    providerName: connector.name,
    status: 'connected',
    mode: 'mock',
    accountLabel,
    connectedAt: now.toISOString(),
    disconnectedAt: null,
  };
  const record = existing
    ? await params.db.updateIndiaRecord(
        params.userId,
        'india_connector_connection',
        existing.id,
        data,
      )
    : await params.db.createIndiaRecord(params.userId, 'india_connector_connection', data);
  if (!record) {
    throw new CommerceError(404, 'Connector connection not found');
  }
  const connection = toConnection(record);
  return {
    ok: true,
    connector: buildStatus(connector, env, connection),
    connection,
    configured: state.configured,
    mode: 'mock',
  };
}

export async function disconnectIndiaConnector(params: {
  db: IndiaStore;
  userId: string;
  providerId: string;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}): Promise<{ ok: true; connector: ConnectorStatus; connected: false; mode: ConnectorMode }> {
  const env = params.env ?? process.env;
  const now = params.now ?? new Date();
  const connector = findConnector(params.providerId);
  const existing = await findConnection(params.db, params.userId, connector.id);
  let connection: IndiaConnectorConnection | null = null;
  if (existing) {
    const updated = await params.db.updateIndiaRecord(
      params.userId,
      'india_connector_connection',
      existing.id,
      { status: 'disconnected', disconnectedAt: now.toISOString() },
    );
    connection = updated ? toConnection(updated) : null;
  }
  const status = buildStatus(connector, env, connection);
  return { ok: true, connector: status, connected: false, mode: status.mode };
}

export async function executeIndiaConnector(params: {
  db: IndiaStore;
  userId: string;
  providerId: string;
  body: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
}): Promise<{
  ok: true;
  provider: string;
  operation: string;
  configured: boolean;
  mode: ConnectorMode;
  result: Record<string, unknown>;
}> {
  const env = params.env ?? process.env;
  const connector = findConnector(params.providerId);
  const state = getConnectorEnvState(connector, env);
  if (state.mode === 'unconfigured') {
    throw new CommerceError(
      503,
      `${connector.name} is not configured. Set ${state.missingEnvKeys.join(', ')} on the server.`,
    );
  }
  const operationId = requireString(params.body?.operation, 'operation', { maxLength: 80 });
  const operation = connector.operations.find((item) => item.id === operationId);
  if (!operation) {
    throw new CommerceError(
      400,
      `Unknown operation "${operationId}" for ${connector.name}. Supported: ${connector.operations
        .map((item) => item.id)
        .join(', ')}`,
    );
  }
  if (state.mode === 'live') {
    throw new CommerceError(501, `Live ${connector.name} execution is not available in this build`);
  }
  const connection = await findConnection(params.db, params.userId, connector.id);
  if (!connection || connection.status !== 'connected') {
    throw new CommerceError(409, `${connector.name} is not connected`);
  }
  const safeParams =
    params.body?.params &&
    typeof params.body.params === 'object' &&
    !Array.isArray(params.body.params)
      ? (params.body.params as Record<string, unknown>)
      : {};
  return {
    ok: true,
    provider: connector.id,
    operation: operation.id,
    configured: state.configured,
    mode: 'mock',
    result: {
      status: 'completed',
      mock: true,
      reference: `mock-${connector.id}-${operation.id}`,
      operation: operation.name,
      params: safeParams,
    },
  };
}
