/**
 * Voice Mode WebSocket wiring (thin, per workspace rules — all behavior lives
 * in @librechat/api's createVoiceGateway). One upgrade path:
 * /api/voice/realtime.
 *
 * Auth hardening (V-19): the JWT/session token still rides the WebSocket
 * subprotocol list, but the server NEVER echoes it. Clients offer
 * [token, 'baanzon.voice.v1']; the server echoes only 'baanzon.voice.v1'.
 * The Origin header is validated against the CORS/voice allowlist.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const { WebSocketServer } = require('ws');
const { logger } = require('@librechat/data-schemas');
const {
  createVoiceGateway,
  buildVoiceConfig,
  transcribeWithBhashini,
  isBhashiniConfigured,
  ioredisClient,
  createVoiceRuntime,
  createVoiceResumeStore,
  createVoiceCostLedger,
  verifyVoiceToken,
  resolveFlagMap,
  createVoiceToolBridge,
  getChatFirstToolDefinitions,
  VOICE_PROTOCOL,
  VOICE_CONVERSATION_MODEL,
  VOICE_ASSISTANT_SENDER,
} = require('@librechat/api');
const { synthesize } = require('~/server/services/Voice/ttsLadder');
const loadCustomConfig = require('~/server/services/Config/loadCustomConfig');
const { saveMessage, getMessages, saveConvo, getConvo, listFlagOverrides } = require('~/models');
const { enforcer } = require('~/server/services/billing/entitlements');

const REALTIME_PATH = '/api/voice/realtime';
const VOICE_MODEL = VOICE_CONVERSATION_MODEL || 'baanzon-voice';
const VOICE_ASSISTANT = VOICE_ASSISTANT_SENDER || 'baanzon-voice';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTEXT_TURNS = 12;
/** Reconnect spam would open paid provider sockets; cap attempts per IP/min. */
const MAX_CONN_PER_MINUTE = 10;

function normalizeOrigin(value) {
  if (!value) {
    return null;
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed === '*') {
    return '*';
  }
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    return new URL(withScheme).origin.toLowerCase();
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

function buildOriginAllowlist(env = process.env) {
  const allowlist = new Set();
  const raw = env.VOICE_ALLOWED_ORIGINS || env.BAANZON_CORS_ALLOWLIST;
  if (raw && raw.trim()) {
    for (const entry of raw.split(',')) {
      const origin = normalizeOrigin(entry);
      if (origin) {
        allowlist.add(origin);
      }
    }
    return allowlist;
  }
  for (const key of ['DOMAIN_CLIENT', 'DOMAIN_SERVER']) {
    const origin = normalizeOrigin(env[key]);
    if (origin) {
      allowlist.add(origin);
    }
  }
  return allowlist;
}

/**
 * Origin allowlist for the upgrade. Browsers always send Origin; missing
 * Origin is rejected unless explicitly allowed for local tooling. Same-host
 * origins are accepted so single-origin deployments keep working even when
 * DOMAIN_CLIENT is unset.
 */
function isAllowedOrigin(origin, env = process.env, hostHeader) {
  if (!origin) {
    return env.VOICE_ALLOW_NO_ORIGIN === 'true';
  }
  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }
  const allowlist = buildOriginAllowlist(env);
  if (allowlist.has('*') || allowlist.has(normalized)) {
    return true;
  }
  if (hostHeader) {
    try {
      const parsed = new URL(normalized);
      const host = String(hostHeader).split(',')[0].trim().toLowerCase();
      if (parsed.host.toLowerCase() === host) {
        return true;
      }
    } catch {
      /* fall through */
    }
  }
  return false;
}

function parseSubprotocolHeader(header) {
  if (Array.isArray(header)) {
    return header.flatMap((value) => parseSubprotocolHeader(value));
  }
  if (typeof header !== 'string') {
    return [];
  }
  return header
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

/** The non-secret protocol echoed by the server, or false when not offered. */
function selectVoiceProtocol(protocols) {
  let list = [];
  if (protocols instanceof Set) {
    list = [...protocols];
  } else if (Array.isArray(protocols)) {
    list = protocols;
  }
  return list.includes(VOICE_PROTOCOL) ? VOICE_PROTOCOL : false;
}

/** First offered subprotocol that is not the public protocol marker = token. */
function extractVoiceToken(protocols) {
  let list = [];
  if (Array.isArray(protocols)) {
    list = protocols;
  } else if (protocols instanceof Set) {
    list = [...protocols];
  }
  return list.find((value) => typeof value === 'string' && value && value !== VOICE_PROTOCOL);
}

/**
 * Trusted client IP: only proxy headers from a loopback/private peer (or when
 * VOICE_TRUST_PROXY=true) are believed, so clients cannot spoof the limiter
 * bucket with X-Forwarded-For / CF-Connecting-IP.
 */
function trustedClientIp(req, env = process.env) {
  const rawRemote = String(req.socket?.remoteAddress || req.connection?.remoteAddress || '');
  const remote = rawRemote.replace(/^::ffff:/, '');
  const isLoopback =
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote.startsWith('10.') ||
    remote.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(remote);
  const trustHeaders = env.VOICE_TRUST_PROXY === 'true' || isLoopback;
  if (trustHeaders) {
    const cf = req.headers?.['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.trim()) {
      return cf.trim().slice(0, 64);
    }
    const forwarded = req.headers?.['x-forwarded-for'];
    const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (typeof first === 'string' && first.split(',')[0].trim()) {
      return first.split(',')[0].trim().slice(0, 64);
    }
  }
  return (remote || 'unknown').slice(0, 64);
}

function counters() {
  return mongoose.connection.db.collection('usage_counters');
}

function voiceDay() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

async function usedSeconds(userId) {
  const counter = await counters().findOne({ key: `voice:${userId}:${voiceDay()}` });
  return counter?.count || 0;
}

/** Wall-clock metering fallback (unified runtime overrides when wired). */
function addSeconds(userId, tier, seconds) {
  return counters()
    .updateOne(
      { key: `voice:${userId}:${voiceDay()}` },
      {
        $setOnInsert: { userId, date: voiceDay(), kind: 'voice' },
        $inc: { count: seconds },
      },
      { upsert: true },
    )
    .catch((err) => logger.warn('[voiceGateway] metering write failed', err));
}

async function tierOf(userId) {
  const user = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { subscriptionTier: 1 } },
    );
  return String(user?.subscriptionTier || 'free').toLowerCase();
}

async function checkRevoked(userId, token) {
  const verified = verifyVoiceToken(token, process.env.JWT_SECRET);
  if (!verified) {
    return true;
  }
  const user = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { passwordVersion: 1 } },
    );
  if (!user) {
    return true;
  }
  if (verified.pv != null && user.passwordVersion != null && verified.pv !== user.passwordVersion) {
    return true;
  }
  return false;
}

/**
 * Thread snapshot for the session. Existing conversation (must belong to the
 * user) → last turns + chain anchor; otherwise create a voice conversation.
 */
async function loadContext(userId, conversationId) {
  let cid = conversationId;
  if (cid && UUID_RE.test(cid)) {
    const convo = await getConvo(userId, cid).catch(() => null);
    if (!convo) {
      cid = null;
    }
  } else {
    cid = null;
  }
  if (!cid) {
    cid = crypto.randomUUID();
    await saveConvo(
      { userId },
      {
        conversationId: cid,
        endpoint: 'agents',
        model: VOICE_MODEL,
        title: 'Voice chat',
      },
      { context: 'api/server/services/Voice/voiceGateway.js - new voice conversation' },
    );
  }
  // Last-12 in chronological order for the LLM history.
  const docs = await getMessages(
    { user: userId, conversationId: cid },
    'messageId sender text createdAt',
    { sort: { createdAt: -1 }, limit: CONTEXT_TURNS },
  );
  const recent = (Array.isArray(docs) ? docs : []).reverse();
  return {
    conversationId: cid,
    turns: recent
      .filter((m) => m?.text && (m.sender === 'User' || m.sender === VOICE_ASSISTANT))
      .map((m) => ({
        role: m.sender === 'User' ? 'user' : 'assistant',
        text: m.text,
      }))
      .slice(-CONTEXT_TURNS),
    parentMessageId: recent.length
      ? (recent[recent.length - 1].messageId?.toString() ?? null)
      : null,
  };
}

/**
 * Persist one turn. Voice turns carry the generic 'baanzon-voice' model and
 * the agents endpoint; users never see (or store) a provider identity.
 */
async function saveTurn({ userId, conversationId, parentMessageId, role, text }) {
  const saved = await saveMessage(
    { userId },
    {
      conversationId,
      parentMessageId: parentMessageId || undefined,
      sender: role === 'user' ? 'User' : VOICE_ASSISTANT,
      isCreatedByUser: role === 'user',
      text,
      model: VOICE_MODEL,
      endpoint: 'agents',
      error: false,
      unfinished: false,
      user: userId,
    },
    { context: 'api/server/services/Voice/voiceGateway.js - voice turn' },
  );
  return saved?.messageId?.toString() ?? saved?._id?.toString() ?? null;
}

function createMongoCounters() {
  return {
    getCounter: async (key) => {
      const row = await counters().findOne({ key });
      return row?.count || 0;
    },
    incCounter: async (key, meta, delta) => {
      await counters().updateOne(
        { key },
        {
          $setOnInsert: { userId: meta.userId, date: meta.date, kind: meta.kind },
          $inc: { count: delta },
        },
        { upsert: true },
      );
    },
  };
}

async function attachVoiceGateway(server) {
  const customConfig = await loadCustomConfig(false).catch(() => null);
  const config = buildVoiceConfig(customConfig?.voice ?? null);
  const accountId = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  const llm = {
    baseUrl: process.env.OPRAIZ_BASEURL,
    apiKey: process.env.OPRAIZ_API_KEY,
  };
  if (!config.enabled || !accountId || !token || !llm.baseUrl || !llm.apiKey) {
    logger.warn('[voiceGateway] voice mode disabled: missing config or credentials');
    return null;
  }

  const runtime = createVoiceRuntime({
    redis: ioredisClient || null,
    mongo: createMongoCounters(),
    enforcer,
    now: Date.now,
  });
  const resumeStore = createVoiceResumeStore({
    redis: ioredisClient || null,
    ttlMs: 60_000,
  });
  const costLedger = createVoiceCostLedger({
    persist: async (record) => {
      await mongoose.connection.db
        .collection('voice_cost_ledger')
        .insertOne({ ...record, createdAt: new Date() });
      logger.info('[voiceGateway] turn cost', {
        userId: record.userId,
        sessionId: record.sessionId,
        turnId: record.turnId,
        estimatedUsd: record.estimatedUsd,
        sttSeconds: record.sttSeconds,
        llmTokens: record.llmTokens,
        ttsChars: record.ttsChars,
      });
    },
    getDailySpend: async (day) => {
      if (!ioredisClient) {
        return 0;
      }
      const raw = await ioredisClient.get(`voice:spend:${day}`);
      return Number(raw) || 0;
    },
    addDailySpend: async (day, usd) => {
      if (!ioredisClient) {
        return;
      }
      await ioredisClient.incrbyfloat(`voice:spend:${day}`, usd);
      await ioredisClient.expire(`voice:spend:${day}`, 3 * 24 * 60 * 60);
    },
    spendCeilingUsd: config.providerSpendCeilingUsd,
    anomalyThresholdUsd: config.anomalyThresholdUsd,
    log: (level, message, meta) => logger[level](`[voiceGateway] ${message}`, meta),
    onAnomaly: (event) => {
      logger.warn('[voiceGateway] provider spend anomaly', {
        kind: event.kind,
        userId: event.record.userId,
        sessionId: event.record.sessionId,
        estimatedUsd: event.record.estimatedUsd,
        dailySpendUsd: event.dailySpendUsd,
        ceilingUsd: event.ceilingUsd,
      });
    },
  });

  const bhashiniStt =
    typeof isBhashiniConfigured === 'function' &&
    isBhashiniConfigured(process.env) &&
    typeof transcribeWithBhashini === 'function'
      ? (opts) =>
          transcribeWithBhashini({
            audio: opts.audio,
            language: opts.language,
            sampleRate: opts.sampleRate,
            env: process.env,
            ...(opts.signal ? { signal: opts.signal } : {}),
            ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}),
          })
      : undefined;

  const verifyToken = async (value) => {
    const verified = verifyVoiceToken(value, process.env.JWT_SECRET);
    if (!verified) {
      return null;
    }
    return { userId: verified.userId, exp: verified.exp, pv: verified.pv };
  };

  const configFlags = customConfig?.featureFlags ?? customConfig?.config?.featureFlags;
  const getFlags = async () => {
    let overrides = [];
    try {
      if (typeof listFlagOverrides === 'function') {
        overrides = (await listFlagOverrides()) || [];
      }
    } catch (err) {
      logger.warn('[voiceGateway] flag overrides unavailable', { error: err.message });
    }
    return resolveFlagMap(configFlags, Array.isArray(overrides) ? overrides : []);
  };

  // Tool bridge stays behind the `voice.tools` flag (checked per connection in
  // the session); the executor reuses the same chat-first tool instances and
  // approval policy as the chat route.
  let voiceToolDefinitions = [];
  if (typeof getChatFirstToolDefinitions === 'function') {
    try {
      voiceToolDefinitions = getChatFirstToolDefinitions() || [];
    } catch (err) {
      logger.warn('[voiceGateway] voice tool definitions unavailable', { error: err.message });
    }
  }
  const voiceTools =
    typeof createVoiceToolBridge === 'function'
      ? createVoiceToolBridge({
          definitions: voiceToolDefinitions,
          execute: async ({ userId, conversationId, name, args, signal }) => {
            const { createChatFirstTools } = require('~/server/services/Tools/chatFirstTools');
            const [instance] = await createChatFirstTools({
              toolNames: [name],
              userId,
              req: { user: { _id: userId }, body: { conversationId } },
            });
            if (!instance) {
              throw new Error('This tool is not configured on this deployment.');
            }
            const raw = await instance.invoke(args, signal ? { signal } : undefined);
            return typeof raw === 'string' ? raw : JSON.stringify(raw);
          },
        })
      : undefined;

  const gateway = createVoiceGateway({
    config,
    cf: { accountId, token },
    llm,
    verifyToken,
    tierOf,
    usedSeconds,
    addSeconds,
    usage: runtime.usage,
    createLease: runtime.createLease,
    sessionRegistry: runtime.sessionRegistry,
    resumeStore,
    checkRevoked,
    recordTurnCost: (entry) => costLedger.record(entry),
    synthesize: (text, lang, opts) => synthesize(text, lang, process.env, opts),
    getFlags,
    ...(voiceTools ? { voiceTools } : {}),
    ...(bhashiniStt ? { bhashiniStt } : {}),
    store: {
      loadContext: (userId, cid) =>
        loadContext(userId, cid).catch((err) => {
          logger.error('[voiceGateway] loadContext failed', err);
          return null;
        }),
      saveTurn: (input) =>
        saveTurn(input).catch((err) => {
          logger.error('[voiceGateway] saveTurn failed', err);
          return null;
        }),
    },
    log: (level, message, meta) => logger[level](`[voiceGateway] ${message}`, meta),
  });

  const wss = new WebSocketServer({
    noServer: true,
    // Echo only the public protocol marker, never the auth token.
    handleProtocols: (protocols) => selectVoiceProtocol(protocols),
  });

  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== REALTIME_PATH) {
      return;
    }
    const reject = (status, reason) => {
      try {
        socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
        socket.destroy();
      } catch {
        /* already gone */
      }
    };
    if (!isAllowedOrigin(req.headers.origin, process.env, req.headers.host)) {
      reject(403, 'Forbidden');
      return;
    }
    const protocols = parseSubprotocolHeader(req.headers['sec-websocket-protocol']);
    if (!protocols.includes(VOICE_PROTOCOL)) {
      reject(400, 'Bad Request');
      return;
    }
    const authToken = extractVoiceToken(protocols);
    if (!authToken) {
      reject(401, 'Unauthorized');
      return;
    }
    const ip = trustedClientIp(req);
    const url = new URL(req.url, 'http://localhost');
    const cid = url.searchParams.get('cid') || undefined;
    const sessionId = url.searchParams.get('sid') || undefined;
    void runtime.connectLimiter
      .hit(ip, MAX_CONN_PER_MINUTE)
      .then((limited) => {
        if (limited) {
          reject(429, 'Too Many Requests');
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          gateway.handleConnection(ws, { token: authToken, cid, sessionId });
        });
      })
      .catch(() => reject(503, 'Service Unavailable'));
  });

  logger.info('[voiceGateway] voice realtime listening on /api/voice/realtime');
  return { wss, gateway, runtime, metrics: gateway.metrics, logger: gateway.logger };
}

module.exports = {
  attachVoiceGateway,
  REALTIME_PATH,
  isAllowedOrigin,
  buildOriginAllowlist,
  parseSubprotocolHeader,
  selectVoiceProtocol,
  extractVoiceToken,
  trustedClientIp,
};
