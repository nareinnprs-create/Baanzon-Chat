import { createHash, createHmac } from 'node:crypto';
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
    envKeys: ['DIGILOCKER_CLIENT_ID', 'DIGILOCKER_CLIENT_SECRET', 'DIGILOCKER_ACCESS_TOKEN'],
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
    envKeys: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_ACCESS_TOKEN'],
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
  credentialExpiresAt?: string | null;
  credentialsExpired?: boolean;
}

export interface IndiaConnectorConnection {
  id: string;
  provider: string;
  providerName: string;
  status: 'connected' | 'disconnected';
  mode: ConnectorMode;
  accountLabel: string | null;
  connectedAt: string | null;
  credentialExpiresAt?: string | null;
  credentialKeys?: string[];
  disconnectedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

const CREDENTIAL_VALUE_MAX = 4096;

function parseCredentialExpiry(body: Record<string, unknown> | undefined): {
  raw: string | null;
  date: Date | null;
} {
  const candidate = body?.credentialExpiresAt ?? body?.expiresAt ?? body?.tokenExpiresAt;
  if (candidate === undefined || candidate === null || candidate === '') {
    return { raw: null, date: null };
  }
  if (typeof candidate !== 'string' && typeof candidate !== 'number') {
    throw new CommerceError(400, 'credentialExpiresAt must be an ISO date');
  }
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) {
    throw new CommerceError(400, 'credentialExpiresAt must be a valid date');
  }
  return { raw: parsed.toISOString(), date: parsed };
}

function validateConnectorCredentials(body: Record<string, unknown> | undefined): string[] {
  const raw = body?.credentials ?? body?.credential;
  if (raw === undefined || raw === null) {
    return [];
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CommerceError(400, 'credentials must be an object of credential fields');
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) {
    throw new CommerceError(400, 'credentials must include at least one field');
  }
  const keys: string[] = [];
  for (const [key, value] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key)) {
      throw new CommerceError(400, `Invalid credential field name: ${key}`);
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new CommerceError(400, `Credential field "${key}" must be a non-empty string`);
    }
    if (value.length > CREDENTIAL_VALUE_MAX) {
      throw new CommerceError(400, `Credential field "${key}" is too long`);
    }
    keys.push(key);
  }
  return keys;
}

function isConnectionExpired(
  connection: IndiaConnectorConnection | null,
  now = new Date(),
): boolean {
  if (!connection?.credentialExpiresAt) return false;
  const expires = new Date(connection.credentialExpiresAt);
  return !Number.isNaN(expires.getTime()) && expires.getTime() <= now.getTime();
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

function endpointBase(env: NodeJS.ProcessEnv, overrideKey: string, fallback: string): string {
  const value = envValue(env, overrideKey) || fallback;
  return value.replace(/\/+$/, '');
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
    connected: connection?.status === 'connected' && !isConnectionExpired(connection),
    connectionId: connection?.id ?? null,
    connectedAt: connection?.status === 'connected' ? connection.connectedAt : null,
    credentialExpiresAt: connection?.credentialExpiresAt ?? null,
    credentialsExpired: isConnectionExpired(connection),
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
  const credentialKeys = validateConnectorCredentials(params.body);
  const expiry = parseCredentialExpiry(params.body);
  if (expiry.date && expiry.date.getTime() <= now.getTime()) {
    throw new CommerceError(400, 'Connector credentials are already expired', {
      code: 'connector_credentials_expired',
      credentialExpiresAt: expiry.raw,
    });
  }

  const accountLabel =
    typeof params.body?.accountLabel === 'string' && params.body.accountLabel.trim()
      ? params.body.accountLabel.trim().slice(0, 120)
      : state.mode === 'live'
        ? connector.name
        : `Mock ${connector.name}`;
  const existing = await findConnection(params.db, params.userId, connector.id);
  const data: Record<string, unknown> = {
    provider: connector.id,
    providerName: connector.name,
    status: 'connected',
    mode: state.mode,
    accountLabel,
    connectedAt: now.toISOString(),
    credentialExpiresAt: expiry.raw,
    ...(credentialKeys.length > 0 ? { credentialKeys } : {}),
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
    mode: state.mode,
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

/* ------------------------------------------------------------------ */
/* Live HTTP adapters                                                  */
/* ------------------------------------------------------------------ */

type IndiaFetch = (input: string, init?: RequestInit) => Promise<Response>;
type Params = Record<string, unknown>;

function readParam(params: Params, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

function requireParamString(params: Params, label: string, ...keys: string[]): string {
  const value = readParam(params, ...keys);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return requireString(value, label, { maxLength: 2000 });
}

function optionalParamString(params: Params, ...keys: string[]): string | undefined {
  const value = readParam(params, ...keys);
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function extractProviderError(payload: unknown): string | undefined {
  if (payload == null) {
    return undefined;
  }
  if (typeof payload === 'string') {
    return payload.trim().slice(0, 200) || undefined;
  }
  if (typeof payload !== 'object') {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  const nestedError = record.error;
  if (typeof nestedError === 'string' && nestedError.trim()) {
    return nestedError.trim().slice(0, 200);
  }
  if (nestedError && typeof nestedError === 'object') {
    const message = (nestedError as Record<string, unknown>).message;
    if (typeof message === 'string' && message.trim()) {
      return message.trim().slice(0, 200);
    }
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message.trim().slice(0, 200);
  }
  if (typeof record.error_description === 'string' && record.error_description.trim()) {
    return record.error_description.trim().slice(0, 200);
  }
  if (typeof record.description === 'string' && record.description.trim()) {
    return record.description.trim().slice(0, 200);
  }
  return undefined;
}

async function providerRequest(
  fetchImpl: IndiaFetch,
  connector: IndiaConnectorDefinition,
  url: string,
  init: RequestInit = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch (error) {
    throw new CommerceError(
      502,
      `${connector.name} request failed: ${error instanceof Error ? error.message : 'network error'}`,
    );
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const detail = extractProviderError(payload);
    throw new CommerceError(
      502,
      `${connector.name} request failed (${response.status})${detail ? `: ${detail}` : ''}`,
    );
  }
  return payload;
}

function jsonInit(method: string, headers: Record<string, string>, body?: unknown): RequestInit {
  const init: RequestInit = {
    method,
    headers: { Accept: 'application/json', ...headers },
  };
  if (body !== undefined) {
    init.headers = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string>),
    };
    init.body = JSON.stringify(body);
  }
  return init;
}

async function executeDigiLocker(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'DIGILOCKER_API_URL', 'https://api.digilocker.gov.in');
  const headers = { Authorization: `Bearer ${envValue(env, 'DIGILOCKER_ACCESS_TOKEN')}` };
  if (operation === 'list_documents') {
    const qs = new URLSearchParams();
    const docType = optionalParamString(params, 'docType', 'type');
    if (docType) {
      qs.set('docType', docType);
    }
    const query = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/partner/v2/documents${query ? `?${query}` : ''}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'fetch_document') {
    const uri = requireParamString(params, 'uri', 'uri', 'documentUri', 'id');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/partner/v2/documents/${encodeURIComponent(uri)}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'verify_aadhaar') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/partner/v2/aadhaar/verify`,
      jsonInit('POST', headers, params),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeAbc(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = envValue(env, 'ABC_API_URL').replace(/\/+$/, '');
  const apiKey = envValue(env, 'ABC_API_KEY');
  const headers = { Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey };
  if (operation === 'get_credits') {
    const qs = new URLSearchParams();
    const learnerId = optionalParamString(params, 'learnerId', 'apaarId', 'learner_id');
    if (learnerId) {
      qs.set('learnerId', learnerId);
    }
    const query = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/credits${query ? `?${query}` : ''}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'link_learner') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/learners/link`,
      jsonInit('POST', headers, params),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeNptel(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'NPTEL_API_URL', 'https://nptel.ac.in');
  const apiKey = envValue(env, 'NPTEL_API_KEY');
  const headers = { Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey };
  if (operation === 'search_courses') {
    const qs = new URLSearchParams();
    const query = optionalParamString(params, 'query', 'q');
    if (query) {
      qs.set('q', query);
    }
    const queryString = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/courses${queryString ? `?${queryString}` : ''}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'get_certificate') {
    const certificateId = requireParamString(
      params,
      'certificateId',
      'certificateId',
      'id',
      'enrollmentId',
    );
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/certificates/${encodeURIComponent(certificateId)}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeSwayam(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'SWAYAM_API_URL', 'https://swayam.gov.in');
  const apiKey = envValue(env, 'SWAYAM_API_KEY');
  const headers = { Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey };
  if (operation === 'search_courses') {
    const qs = new URLSearchParams();
    const query = optionalParamString(params, 'query', 'q');
    if (query) {
      qs.set('q', query);
    }
    const queryString = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/courses${queryString ? `?${queryString}` : ''}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'get_enrollment') {
    const enrollmentId = requireParamString(
      params,
      'enrollmentId',
      'enrollmentId',
      'id',
      'learnerId',
    );
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/enrollments/${encodeURIComponent(enrollmentId)}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeTally(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = envValue(env, 'TALLY_API_URL').replace(/\/+$/, '');
  const company = envValue(env, 'TALLY_COMPANY');
  const headers: Record<string, string> = { 'X-Company': company };
  if (envValue(env, 'TALLY_API_KEY')) {
    headers.Authorization = `Bearer ${envValue(env, 'TALLY_API_KEY')}`;
  }
  if (operation === 'sync_ledgers') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/ledgers?company=${encodeURIComponent(company)}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'push_invoice') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/vouchers`,
      jsonInit('POST', headers, { company, ...params }),
    );
  }
  if (operation === 'get_trial_balance') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/trial-balance?company=${encodeURIComponent(company)}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeZoho(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'ZOHO_API_URL', 'https://www.zohoapis.in/books/v3');
  const headers = { Authorization: `Zoho-oauthtoken ${envValue(env, 'ZOHO_ACCESS_TOKEN')}` };
  if (operation === 'list_invoices') {
    const qs = new URLSearchParams();
    const orgId = optionalParamString(params, 'organizationId', 'organization_id');
    if (orgId) {
      qs.set('organization_id', orgId);
    }
    const query = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/invoices${query ? `?${query}` : ''}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'create_invoice') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/invoices`,
      jsonInit('POST', headers, params),
    );
  }
  if (operation === 'list_contacts') {
    return providerRequest(fetchImpl, connector, `${base}/contacts`, jsonInit('GET', headers));
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeRazorpay(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'RAZORPAY_API_URL', 'https://api.razorpay.com/v1');
  const keyId = envValue(env, 'RAZORPAY_KEY_ID');
  const keySecret = envValue(env, 'RAZORPAY_KEY_SECRET');
  const headers = {
    Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
  };
  if (operation === 'create_payment_link') {
    const amountInr = readParam(params, 'amountInr');
    const amountPaise = readParam(params, 'amount');
    let amount: number;
    if (typeof amountPaise === 'number' && Number.isFinite(amountPaise) && amountPaise > 0) {
      amount = Math.round(amountPaise);
    } else if (
      amountInr !== undefined &&
      Number.isFinite(Number(amountInr)) &&
      Number(amountInr) > 0
    ) {
      amount = Math.round(Number(amountInr) * 100);
    } else {
      throw new CommerceError(400, 'amountInr is required');
    }
    const { amountInr: _ignored, ...rest } = params;
    const body = {
      currency: 'INR',
      description: 'Payment link',
      ...rest,
      amount,
    };
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/payment_links`,
      jsonInit('POST', headers, body),
    );
  }
  if (operation === 'verify_payment') {
    const paymentId = requireParamString(params, 'paymentId', 'paymentId', 'id');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/payments/${encodeURIComponent(paymentId)}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'list_payments') {
    const count = readParam(params, 'count', 'limit');
    const qs = new URLSearchParams({ count: String(Number.isFinite(Number(count)) ? count : 20) });
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/payments?${qs.toString()}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executePhonePe(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'PHONEPE_API_URL', 'https://api.phonepe.com/apis/hermes');
  const merchantId = envValue(env, 'PHONEPE_MERCHANT_ID');
  const saltKey = envValue(env, 'PHONEPE_SALT_KEY');
  const saltIndex = envValue(env, 'PHONEPE_SALT_INDEX') || '1';
  const sign = (value: string): string =>
    `${createHash('sha256').update(`${value}${saltKey}`).digest('hex')}###${saltIndex}`;
  if (operation === 'create_order') {
    const path = '/pg/v1/pay';
    const amount = readParam(params, 'amount');
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      throw new CommerceError(400, 'amount is required');
    }
    const body = {
      merchantId,
      merchantTransactionId:
        optionalParamString(params, 'merchantTransactionId') ?? `bz-${Date.now()}`,
      ...params,
      amount: Math.round(Number(amount)),
    };
    const payload = JSON.stringify(body);
    const headers = {
      'X-VERIFY': `${createHash('sha256').update(`${payload}${path}${saltIndex}${saltKey}`).digest('hex')}###${saltIndex}`,
      'X-MERCHANT-ID': merchantId,
    };
    return providerRequest(fetchImpl, connector, `${base}${path}`, jsonInit('POST', headers, body));
  }
  if (operation === 'check_status') {
    const transactionId = requireParamString(
      params,
      'transactionId',
      'transactionId',
      'merchantTransactionId',
      'orderId',
    );
    const path = `/pg/v1/status/${encodeURIComponent(merchantId)}/${encodeURIComponent(transactionId)}`;
    const headers = {
      'X-VERIFY': sign(path),
      'X-MERCHANT-ID': merchantId,
    };
    return providerRequest(fetchImpl, connector, `${base}${path}`, jsonInit('GET', headers));
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executePaytm(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'PAYTM_API_URL', 'https://securegw.paytm.in');
  const mid = envValue(env, 'PAYTM_MID');
  const merchantKey = envValue(env, 'PAYTM_MERCHANT_KEY');
  const signBody = (body: Record<string, unknown>) => ({
    head: {
      clientId: 'WEB',
      version: 'v1',
      signature: createHmac('sha256', merchantKey).update(JSON.stringify(body)).digest('hex'),
    },
    body,
  });
  if (operation === 'create_order') {
    const orderId = optionalParamString(params, 'orderId') ?? `bz-${Date.now()}`;
    const amount = readParam(params, 'amount', 'txnAmount');
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      throw new CommerceError(400, 'amount is required');
    }
    const body = { requestType: 'Payment', mid, orderId, ...params, txnAmount: String(amount) };
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(mid)}&orderId=${encodeURIComponent(orderId)}`,
      jsonInit('POST', { 'X-MID': mid }, signBody(body)),
    );
  }
  if (operation === 'check_status') {
    const orderId = requireParamString(params, 'orderId', 'orderId', 'transactionId');
    const body = { mid, orderId };
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/v3/order/status?mid=${encodeURIComponent(mid)}`,
      jsonInit('POST', { 'X-MID': mid }, signBody(body)),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeShiprocket(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'SHIPROCKET_API_URL', 'https://apiv2.shiprocket.in/v1/external');
  const login = (await providerRequest(
    fetchImpl,
    connector,
    `${base}/auth/login`,
    jsonInit(
      'POST',
      {},
      {
        email: envValue(env, 'SHIPROCKET_EMAIL'),
        password: envValue(env, 'SHIPROCKET_PASSWORD'),
      },
    ),
  )) as Record<string, unknown> | null;
  const token =
    (typeof login?.token === 'string' && login.token) ||
    (login?.data &&
    typeof login.data === 'object' &&
    typeof (login.data as Record<string, unknown>).token === 'string'
      ? ((login.data as Record<string, unknown>).token as string)
      : '');
  if (!token) {
    throw new CommerceError(502, `${connector.name} login did not return a token`);
  }
  const headers = { Authorization: `Bearer ${token}` };
  if (operation === 'create_shipment') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/orders/create/adhoc`,
      jsonInit('POST', headers, params),
    );
  }
  if (operation === 'track_shipment') {
    const awb = requireParamString(params, 'awb', 'awb', 'waybill', 'trackingId');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/courier/track/awb/${encodeURIComponent(awb)}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'serviceability') {
    const delivery = requireParamString(
      params,
      'deliveryPostcode',
      'deliveryPostcode',
      'deliveryPincode',
      'pincode',
    );
    const pickup = optionalParamString(params, 'pickupPostcode', 'pickupPincode', 'pickup') ?? '';
    const qs = new URLSearchParams({
      pickup_postcode: pickup,
      delivery_postcode: delivery,
      cod: params.cod === true || params.cod === 1 || params.cod === '1' ? '1' : '0',
      weight: String(readParam(params, 'weight') ?? '0.5'),
    });
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/courier/serviceability/?${qs.toString()}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeDelhivery(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'DELHIVERY_API_URL', 'https://track.delhivery.com');
  const headers = { Authorization: `Token ${envValue(env, 'DELHIVERY_API_TOKEN')}` };
  if (operation === 'create_shipment') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/cmu/create.json`,
      jsonInit('POST', headers, { format: 'json', ...params }),
    );
  }
  if (operation === 'track_shipment') {
    const waybill = requireParamString(params, 'waybill', 'waybill', 'awb', 'trackingId');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/api/v1/packages/json/?waybill=${encodeURIComponent(waybill)}`,
      jsonInit('GET', headers),
    );
  }
  if (operation === 'serviceability') {
    const pincode = requireParamString(params, 'pincode', 'pincode', 'postalCode');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pincode)}`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeWhatsAppBusiness(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'WHATSAPP_API_URL', 'https://graph.facebook.com/v19.0');
  const phoneNumberId = envValue(env, 'WHATSAPP_PHONE_NUMBER_ID');
  const headers = { Authorization: `Bearer ${envValue(env, 'WHATSAPP_ACCESS_TOKEN')}` };
  if (operation === 'send_message') {
    const to = requireParamString(params, 'to', 'to', 'phone', 'recipient');
    const message = requireParamString(params, 'message', 'message', 'text', 'body');
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/${encodeURIComponent(phoneNumberId)}/messages`,
      jsonInit('POST', headers, {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: message },
      }),
    );
  }
  if (operation === 'send_template') {
    const to = requireParamString(params, 'to', 'to', 'phone', 'recipient');
    const name = requireParamString(params, 'templateName', 'templateName', 'name', 'template');
    const language = optionalParamString(params, 'language', 'languageCode') ?? 'en';
    const template: Record<string, unknown> = { name, language: { code: language } };
    if (Array.isArray(params.components)) {
      template.components = params.components;
    }
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/${encodeURIComponent(phoneNumberId)}/messages`,
      jsonInit('POST', headers, {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template,
      }),
    );
  }
  if (operation === 'get_status') {
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`,
      jsonInit('GET', headers),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeTelegram(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  const base = endpointBase(env, 'TELEGRAM_API_URL', 'https://api.telegram.org');
  const token = envValue(env, 'TELEGRAM_BOT_TOKEN');
  if (operation === 'send_message') {
    const chatId = requireParamString(params, 'chatId', 'chatId', 'chat_id', 'to');
    const text = requireParamString(params, 'text', 'text', 'message');
    const body: Record<string, unknown> = { chat_id: chatId, text };
    const parseMode = optionalParamString(params, 'parseMode', 'parse_mode');
    if (parseMode) {
      body.parse_mode = parseMode;
    }
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/bot${token}/sendMessage`,
      jsonInit('POST', {}, body),
    );
  }
  if (operation === 'get_updates') {
    const qs = new URLSearchParams();
    const limit = readParam(params, 'limit');
    if (limit !== undefined && Number.isFinite(Number(limit))) {
      qs.set('limit', String(Math.min(100, Math.max(1, Math.round(Number(limit))))));
    }
    const offset = readParam(params, 'offset');
    if (offset !== undefined && Number.isFinite(Number(offset))) {
      qs.set('offset', String(Math.round(Number(offset))));
    }
    const query = qs.toString();
    return providerRequest(
      fetchImpl,
      connector,
      `${base}/bot${token}/getUpdates${query ? `?${query}` : ''}`,
      jsonInit('GET', {}),
    );
  }
  throw new CommerceError(400, `Unsupported ${connector.name} operation: ${operation}`);
}

async function executeLiveOperation(
  connector: IndiaConnectorDefinition,
  operation: string,
  params: Params,
  env: NodeJS.ProcessEnv,
  fetchImpl: IndiaFetch,
): Promise<unknown> {
  switch (connector.id) {
    case 'digilocker':
      return executeDigiLocker(connector, operation, params, env, fetchImpl);
    case 'abc':
      return executeAbc(connector, operation, params, env, fetchImpl);
    case 'nptel':
      return executeNptel(connector, operation, params, env, fetchImpl);
    case 'swayam':
      return executeSwayam(connector, operation, params, env, fetchImpl);
    case 'tally':
      return executeTally(connector, operation, params, env, fetchImpl);
    case 'zoho':
      return executeZoho(connector, operation, params, env, fetchImpl);
    case 'razorpay':
      return executeRazorpay(connector, operation, params, env, fetchImpl);
    case 'phonepe':
      return executePhonePe(connector, operation, params, env, fetchImpl);
    case 'paytm':
      return executePaytm(connector, operation, params, env, fetchImpl);
    case 'shiprocket':
      return executeShiprocket(connector, operation, params, env, fetchImpl);
    case 'delhivery':
      return executeDelhivery(connector, operation, params, env, fetchImpl);
    case 'whatsapp-business':
      return executeWhatsAppBusiness(connector, operation, params, env, fetchImpl);
    case 'telegram':
      return executeTelegram(connector, operation, params, env, fetchImpl);
    default:
      throw new CommerceError(404, `Unknown connector provider: ${connector.id}`);
  }
}

function toResultData(payload: unknown): Record<string, unknown> {
  if (payload != null && typeof payload === 'object' && !Array.isArray(payload)) {
    return payload as Record<string, unknown>;
  }
  return { value: payload };
}

export async function executeIndiaConnector(params: {
  db: IndiaStore;
  userId: string;
  providerId: string;
  body: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: IndiaFetch;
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
  const connection = await findConnection(params.db, params.userId, connector.id);
  if (!connection || connection.status !== 'connected') {
    throw new CommerceError(409, `${connector.name} is not connected`);
  }
  if (isConnectionExpired(connection)) {
    throw new CommerceError(
      409,
      `${connector.name} credentials have expired. Reconnect the connector.`,
      {
        code: 'connector_credentials_expired',
        credentialExpiresAt: connection.credentialExpiresAt ?? null,
      },
    );
  }
  const safeParams =
    params.body?.params &&
    typeof params.body.params === 'object' &&
    !Array.isArray(params.body.params)
      ? (params.body.params as Record<string, unknown>)
      : {};
  if (state.mode === 'live') {
    const fetchImpl: IndiaFetch = params.fetchImpl ?? ((input, init) => fetch(input, init));
    const payload = await executeLiveOperation(connector, operation.id, safeParams, env, fetchImpl);
    return {
      ok: true,
      provider: connector.id,
      operation: operation.id,
      configured: true,
      mode: 'live',
      result: {
        status: 'completed',
        live: true,
        data: toResultData(payload),
      },
    };
  }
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
