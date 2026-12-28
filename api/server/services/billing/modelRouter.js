/**
 * Baanzon model system v2: five public models, tier-resolved failover chains.
 *
 * The client only ever sees and sends public keys: the five baanzon.yaml spec
 * slugs (PUBLIC_MODELS below) and a capability `lane` (fast/balanced/reasoning/
 * vision/coding). routeModel resolves those to a concrete model id at
 * generation: the slug picks the public model, the tier picks the primary
 * backing, and the chain carries equally-powerful alternates for automatic
 * failover (see installModelFailover). Concrete `@cf/...` ids pass through
 * untouched so in-flight clients and stored presets keep working.
 *
 * Indic lane: when the message text carries Indic script (any of the 22
 * scheduled languages), the same chain reorders Indic-strongest first, so
 * every public model answers Indian languages from its best backings.
 *
 * Windows (live-probed 2026-11-20): glm-4.7-flash 131k, glm-5.3/
 * deepseek-v4.1-flash 1M, gpt-oss-120b 128k, gpt-oss-20b 128k, coder-32b 32k,
 * llama-3.3-70b 128k, llama-3.2-3b 128k, llama-4-scout 256k,
 * llama-3.2-11b-vision 128k, mistral-small 128k, gemma-4-26b 128k. Budgets
 * stay under the window.
 */
const { encodeEphemeralAgentId, parseEphemeralAgentId } = require('librechat-data-provider');

/** Context/reply budgets per tier (shared across models; windows are bigger). */
const TIER_BUDGETS = {
  free: { maxContextTokens: 120000, max_tokens: 8000 },
  lite: { maxContextTokens: 900000, max_tokens: 12000 },
  pro: { maxContextTokens: 900000, max_tokens: 16000 },
  enterprise: { maxContextTokens: 900000, max_tokens: 16000 },
};

/** Per-model overrides where the primary window is smaller than the tier default. */
const MODEL_BUDGET_OVERRIDES = {
  'baanzon-reasoning': {
    free: { maxContextTokens: 64000, max_tokens: 8000 },
    pro: { maxContextTokens: 112000, max_tokens: 16000 },
  },
  'baanzon-code': {
    free: { maxContextTokens: 24000, max_tokens: 8000 },
    lite: { maxContextTokens: 24000, max_tokens: 12000 },
    pro: { maxContextTokens: 240000, max_tokens: 16000 },
    enterprise: { maxContextTokens: 240000, max_tokens: 16000 },
  },
  'baanzon-swift': {
    free: { maxContextTokens: 120000, max_tokens: 8000 },
    lite: { maxContextTokens: 120000, max_tokens: 12000 },
    pro: { maxContextTokens: 900000, max_tokens: 16000 },
    enterprise: { maxContextTokens: 900000, max_tokens: 16000 },
  },
  'baanzon-vision': {
    free: { maxContextTokens: 112000, max_tokens: 8000 },
    lite: { maxContextTokens: 112000, max_tokens: 12000 },
    pro: { maxContextTokens: 112000, max_tokens: 16000 },
    enterprise: { maxContextTokens: 112000, max_tokens: 16000 },
  },
};

/** Ordered vision failover: strongest reader first, OCR/detail model last.
 *  Every member accepts an image; the shim translates each model's own run
 *  shape (see packages/api cloudflareVisionRun).
 *
 *  llama-3.2-11b is deliberately absent: in the 2026-12-10 probe it did not
 *  transcribe at all and invented UI that was not in the image ("language
 *  dropdown"), so as a fallback it produced confident fiction. Scout and
 *  mistral both transcribe; moondream covers English detail and refuses Indic. */
const VISION_CHAIN = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/moondream/moondream3.1-9B-A2B',
];

/**
 * Ordered failover chains: slug x tier -> concrete model ids, equally-powerful
 * primary first. installGatewayFailover hops to the next id on 404/410/429/5xx
 * before the first token, so a deprecated or saturated model never errors.
 * Every member was live-probed against the account (2026-11-20); the previous
 * set lost 7 chat + 4 image models to deprecation.
 */
const CHAINS = {
  'baanzon-intelligence': {
    free: ['@cf/zai-org/glm-4.7-flash', '@cf/openai/gpt-oss-20b', '@cf/zai-org/glm-5.3'],
    lite: ['@cf/zai-org/glm-5.3', '@cf/zai-org/glm-4.7-flash', '@cf/openai/gpt-oss-20b'],
    pro: [
      '@cf/zai-org/glm-5.3',
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/openai/gpt-oss-120b',
    ],
    enterprise: [
      '@cf/zai-org/glm-5.3',
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/openai/gpt-oss-120b',
    ],
  },
  'baanzon-reasoning': {
    free: [
      '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
      '@cf/openai/gpt-oss-120b',
      '@cf/zai-org/glm-5.3',
    ],
    lite: [
      '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
      '@cf/openai/gpt-oss-120b',
      '@cf/zai-org/glm-5.3',
    ],
    pro: [
      '@cf/openai/gpt-oss-120b',
      '@cf/zai-org/glm-5.3',
      '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    ],
    enterprise: [
      '@cf/openai/gpt-oss-120b',
      '@cf/zai-org/glm-5.3',
      '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    ],
  },
  'baanzon-code': {
    free: [
      '@cf/qwen/qwen2.5-coder-32b-instruct',
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/zai-org/glm-5.3',
    ],
    lite: [
      '@cf/qwen/qwen2.5-coder-32b-instruct',
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/zai-org/glm-5.3',
    ],
    pro: [
      '@cf/qwen/qwen2.5-coder-32b-instruct',
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/zai-org/glm-5.3',
    ],
    enterprise: [
      '@cf/qwen/qwen2.5-coder-32b-instruct',
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/zai-org/glm-5.3',
    ],
  },
  'baanzon-swift': {
    free: ['@cf/zai-org/glm-4.7-flash', '@cf/openai/gpt-oss-20b'],
    lite: ['@cf/zai-org/glm-4.7-flash', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'],
    pro: ['@cf/zai-org/glm-5.3', '@cf/openai/gpt-oss-20b'],
    enterprise: ['@cf/zai-org/glm-5.3', '@cf/openai/gpt-oss-20b'],
  },
  /** Vision answers from the same models on every tier: an image is read as
   *  well on Free as on Pro. Only models that actually accept image parts are
   *  in the chain - a text-only fallback would answer without the image. */
  'baanzon-vision': {
    free: VISION_CHAIN,
    lite: VISION_CHAIN,
    pro: VISION_CHAIN,
    enterprise: VISION_CHAIN,
  },
};

/** The five public slugs (spec names in baanzon.yaml). Exported for callers
 *  that validate user-sent keys. */
const PUBLIC_MODELS = Object.keys(CHAINS);

/** Catalog metadata for the user-facing model surface: lane ownership, relative
 *  cost tier and expected first-token latency. Approximate on purpose - the UI
 *  uses these for badges, while authoritative pricing still comes from tokenConfig. */
const MODEL_CATALOG = {
  'baanzon-intelligence': {
    label: 'Baanzon Intelligence',
    lanes: ['balanced'],
    costTier: 'medium',
    estimatedLatencyMs: 1200,
  },
  'baanzon-reasoning': {
    label: 'Baanzon Deep Reasoning',
    lanes: ['reasoning'],
    costTier: 'high',
    estimatedLatencyMs: 2600,
  },
  'baanzon-code': {
    label: 'Baanzon Code',
    lanes: ['coding'],
    costTier: 'medium',
    estimatedLatencyMs: 1400,
  },
  'baanzon-swift': {
    label: 'Baanzon Swift',
    lanes: ['fast'],
    costTier: 'low',
    estimatedLatencyMs: 600,
  },
  'baanzon-vision': {
    label: 'Baanzon Vision',
    lanes: ['vision'],
    costTier: 'medium',
    estimatedLatencyMs: 1800,
  },
};

/** Public slug + catalog metadata for a concrete model id or public key. */
function getModelMetadata(modelOrSlug) {
  const raw = String(modelOrSlug || '');
  const slug = PUBLIC_MODELS.includes(raw)
    ? raw
    : (ALIASES[raw] ?? PUBLIC_MODEL_BY_RAW[raw] ?? null);
  if (!slug || !MODEL_CATALOG[slug]) {
    return null;
  }
  return { slug, ...MODEL_CATALOG[slug] };
}

/** Model catalog for a tier: primary model, ordered failover chain and budgets
 *  per public slug, plus cost/latency metadata for UI and ops surfaces. */
function getModelCatalog(tier) {
  const t = String(tier || 'free').toLowerCase();
  return PUBLIC_MODELS.map((slug) => {
    const meta = MODEL_CATALOG[slug];
    const chain = resolveModelChain(t, slug);
    const budgets = {
      ...(TIER_BUDGETS[t] || TIER_BUDGETS.free),
      ...(MODEL_BUDGET_OVERRIDES[slug]?.[t] || {}),
    };
    return {
      slug,
      label: meta.label,
      lanes: meta.lanes.slice(),
      costTier: meta.costTier,
      estimatedLatencyMs: meta.estimatedLatencyMs,
      model: chain[0] ?? null,
      chain,
      maxContextTokens: budgets.maxContextTokens,
      max_tokens: budgets.max_tokens,
    };
  });
}

/** Every concrete id the platform actually serves: the chain members. An id
 *  outside this set cannot answer, so `routeModel` never sends it raw. */
const KNOWN_MODELS = new Set(Object.values(CHAINS).flatMap((tiers) => Object.values(tiers).flat()));

/** Legacy keys (v1 brand keys + retired spec slugs) -> current slug. Stored
 *  conversations and old clients keep working; never surfaces in the UI. */
const ALIASES = {
  baanzon: 'baanzon-intelligence',
  'baanzon-ai': 'baanzon-intelligence',
  'baanzon-flash': 'baanzon-intelligence',
  'baanzon-polyglot': 'baanzon-intelligence',
  'baanzon-scribe': 'baanzon-intelligence',
  'baanzon-ara': 'baanzon-reasoning',
  'baanzon-reasoner': 'baanzon-reasoning',
  'baanzon-chenni': 'baanzon-code',
  'baanzon-code-xl': 'baanzon-code',
  'baanzon-turbo': 'baanzon-swift',
  'baanzon-rapid': 'baanzon-swift',
};

/** Capability lane -> public model. `balanced` keeps the requested slug (the
 *  user's/spec's choice); the other lanes route to the lane's own model. */
const LANE_SLUGS = {
  fast: 'baanzon-swift',
  reasoning: 'baanzon-reasoning',
  coding: 'baanzon-code',
  vision: 'baanzon-vision',
};

/** Indic scripts (scheduled languages): Devanagari, Bengali-Assamese,
 *  Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Sinhala. */
const INDIC_SCRIPT_RE =
  // Script blocks, not combining sequences: the rule cannot tell them apart.
  // eslint-disable-next-line no-misleading-character-class
  /[\u0900-\u097F\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B00-\u0B7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F\u0D80-\u0DFF]/;

/** Indic strength ranking (lower = stronger) used to reorder a chain when the
 *  message is Indic. Members absent from the map sort last, order preserved. */
const INDIC_RANK = {
  '@cf/zai-org/glm-5.3': 0,
  '@cf/deepseek-ai/deepseek-v4.1-flash-1017': 1,
  '@cf/google/gemma-4-26b-a4b-it': 2,
  '@cf/qwen/qwen2.5-coder-32b-instruct': 3,
  '@cf/zai-org/glm-4.7-flash': 4,
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': 5,
  '@cf/openai/gpt-oss-120b': 6,
  '@cf/openai/gpt-oss-20b': 7,
  '@cf/mistralai/mistral-small-3.1-24b-instruct': 8,
  '@cf/meta/llama-4-scout-17b-16e-instruct': 9,
  '@cf/meta/llama-3.2-11b-vision-instruct': 10,
};

/** Live overrides set by the ops `model.assign` action (no reload needed). */
const MODEL_OVERRIDES = new Map();

function setModelAssignment(product, layers) {
  const key = String(product || '');
  const clean = (Array.isArray(layers) ? layers : []).map(String).filter(Boolean);
  if (!key || clean.length === 0) {
    return false;
  }
  MODEL_OVERRIDES.set(key, clean);
  return true;
}

function getModelAssignment(product) {
  return MODEL_OVERRIDES.get(String(product)) ?? null;
}

/** Reload persisted assignments; the jobs timer calls this to converge slots. */
async function loadModelAssignments() {
  try {
    const mongoose = require('mongoose');
    const docs = await mongoose.connection.db
      .collection('ops_settings')
      .find({ _id: /^model-assignment:/ })
      .toArray();
    for (const doc of docs) {
      setModelAssignment(String(doc._id).replace('model-assignment:', ''), doc.layers);
    }
  } catch {
    // A missing DB must not break routing.
  }
}

/** Detects the 22 scheduled Indian languages by Unicode script range. */
function isIndicText(text) {
  return typeof text === 'string' && INDIC_SCRIPT_RE.test(text);
}

/** The slug's tier chain, Indic-strongest first when the text is Indic. */
function resolveModelChain(tier, slug, text) {
  const normalizedSlug = ALIASES[slug] ?? slug;
  /** Live `model.assign` override: applies without a config reload. */
  const override = MODEL_OVERRIDES.get(String(slug)) ?? MODEL_OVERRIDES.get(normalizedSlug);
  if (override && override.length > 0) {
    return override.slice();
  }
  const tiers = CHAINS[normalizedSlug];
  if (!tiers) {
    return [];
  }
  const chain = (tiers[String(tier || 'free').toLowerCase()] || tiers.free).slice();
  if (isIndicText(text)) {
    chain.sort((a, b) => (INDIC_RANK[a] ?? 99) - (INDIC_RANK[b] ?? 99));
  }
  return chain;
}

/** raw id -> its ordered alternates (same chain, minus itself), for the fetch
 *  failover wrapper that never sees the slug or tier. */
const RAW_FAILOVER = {};
for (const tiers of Object.values(CHAINS)) {
  for (const chain of Object.values(tiers)) {
    chain.forEach((raw, index) => {
      const rest = chain.slice(index + 1);
      const existing = RAW_FAILOVER[raw];
      if (!existing) {
        RAW_FAILOVER[raw] = rest.slice();
        return;
      }
      for (const candidate of rest) {
        if (!existing.includes(candidate)) {
          existing.push(candidate);
        }
      }
    });
  }
}

const FALLBACK = {
  model: '@cf/zai-org/glm-4.7-flash',
  maxContextTokens: 120000,
  max_tokens: 8000,
};

/**
 * Resolves a generation request to its concrete model and budgets.
 * - concrete `@cf/...` ids pass through (stored presets keep working)
 * - slug (or lane, or legacy alias) resolves into the slug's tier chain
 * - `text` (optional) triggers the Indic reorder
 * Returns { model, maxContextTokens, max_tokens, chain } or null when the
 * request is not a Baanzon key and not a concrete model id.
 */
function routeModel(tier, requested, lane, text) {
  const requestedStr = String(requested || '');
  const t = String(tier || 'free').toLowerCase();
  if (requestedStr.startsWith('@cf/')) {
    if (KNOWN_MODELS.has(requestedStr)) {
      return { model: requestedStr };
    }
    /**
     * A saved agent or preset can pin a raw id the gateway does not serve
     * (retired, mistyped, or never deployed). Sending it straight through
     * produced `illegal_model_request` on every turn with no failover, so an
     * unknown concrete id resolves to the default chain instead.
     */
    const fallbackChain = CHAINS['baanzon-intelligence'][t] || CHAINS['baanzon-intelligence'].free;
    return {
      model: fallbackChain[0],
      ...(TIER_BUDGETS[t] || TIER_BUDGETS.free),
      ...(MODEL_BUDGET_OVERRIDES['baanzon-intelligence']?.[t] || {}),
      chain: fallbackChain,
    };
  }

  const laneSlug = LANE_SLUGS[String(lane || '').toLowerCase()];
  const slug =
    laneSlug ??
    ALIASES[requestedStr] ??
    (PUBLIC_MODELS.includes(requestedStr) ? requestedStr : null);

  if (!slug) {
    return null;
  }

  const chain = resolveModelChain(t, slug, text);
  if (chain.length === 0) {
    return null;
  }

  const budgets = {
    ...(TIER_BUDGETS[t] || TIER_BUDGETS.free),
    ...(MODEL_BUDGET_OVERRIDES[slug]?.[t] || {}),
  };
  return { model: chain[0], ...budgets, chain };
}

/** Conservative text heuristics for auto task routing (explicit model choices win). */
const CODING_TASK_RE =
  /(```|^\s*(?:import\s|from\s|def\s|class\s|function\s|const\s|let\s|var\s|SELECT\s|CREATE\s+TABLE|UPDATE\s|DELETE\s+FROM)|\b(?:function|async|await|console\.log|docker|python|javascript|typescript|sql|regex|debug|refactor|compile|unit test|api endpoint|code review|source code)\b|\b(?:git|npm)\s+\w|\bwrite (?:a |an )?(?:code|script|function|query)\b|\b(?:stack trace|bug in|fix this bug)\b)/im;
const REASONING_TASK_RE =
  /\b(?:step[- ]by[- ]step|prove|proof|derive|derivation|theorem|analy[sz]e|analysis|reasoning|logic puzzle|riddle|trade[- ]?offs?|compare and contrast|root cause|why does|why is|architecture decision|plan out|plan a|plan the|strategy|evaluate|critique)\b|\b(?:calculate|solve)\b[^.\n]*\b(?:equation|integral|probability|math|puzzle)\b/im;
const FAST_TASK_RE =
  /^(?:hi|hello|hey|namaste|thanks|thank you|thx|ok|okay|yes|no|bye|good (?:morning|evening|afternoon))\b[\s!.?]*$/i;

/**
 * Infers a capability lane from the message text, or null for balanced.
 * Deterministic and conservative: explicit `lane` or model slug still wins.
 */
function inferTaskLane(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  if (CODING_TASK_RE.test(trimmed)) {
    return 'coding';
  }
  if (REASONING_TASK_RE.test(trimmed)) {
    return 'reasoning';
  }
  if (FAST_TASK_RE.test(trimmed)) {
    return 'fast';
  }
  return null;
}

/**
 * Task-aware routing for callers that leave model choice on auto (`requested`
 * empty or `'auto'`). Explicit slugs, aliases and concrete `@cf/...` ids are
 * passed to `routeModel` unchanged so a user's saved model is never overridden.
 * Returns the `routeModel` shape plus the chosen `lane`.
 */
function routeModelForTask(tier, requested, text) {
  const raw = String(requested || '').trim();
  const isAuto = raw === '' || raw.toLowerCase() === 'auto';
  if (!isAuto) {
    return routeModel(tier, raw, undefined, text);
  }
  const lane = inferTaskLane(text);
  const routed = routeModel(tier, 'baanzon-intelligence', lane ?? undefined, text);
  return routed ? { ...routed, lane: lane ?? 'balanced' } : null;
}

/**
 * Single entry point for generation call sites that have an optional explicit
 * lane and a requested model that may be empty/`auto`.
 * - An explicit non-balanced lane wins (including `vision`).
 * - `balanced` keeps an explicit model; on auto it pins the balanced model.
 * - No lane falls through to task-aware auto routing.
 */
function routeRequestModel(tier, requested, lane, text) {
  const requestedLane = String(lane || '')
    .trim()
    .toLowerCase();
  if (requestedLane && requestedLane !== 'balanced') {
    return routeModel(tier, requested, requestedLane, text);
  }
  const raw = String(requested || '').trim();
  const isAuto = raw === '' || raw.toLowerCase() === 'auto';
  if (requestedLane === 'balanced') {
    if (!isAuto) {
      return routeModel(tier, raw, undefined, text);
    }
    const routed = routeModel(tier, 'baanzon-intelligence', undefined, text);
    return routed ? { ...routed, lane: 'balanced' } : null;
  }
  return routeModelForTask(tier, raw, text);
}

/** Maps a concrete model id back to its public slug, for user-facing payloads.
 *  Every chain member maps, so failover never leaks a vendor id to the UI. */
const PUBLIC_MODEL_BY_RAW = {};
for (const [slug, tiers] of Object.entries(CHAINS)) {
  for (const chain of Object.values(tiers)) {
    for (const raw of chain) {
      if (!(raw in PUBLIC_MODEL_BY_RAW)) {
        PUBLIC_MODEL_BY_RAW[raw] = slug;
      }
    }
  }
}

/** Resolves any Baanzon key (public slug, legacy alias or concrete id) to the
 *  concrete id to send for a context-free caller (the gateway fetch wrapper
 *  has no request tier; the free chain's primary is the shared default). */
function resolvePublicModelKey(key) {
  const raw = String(key || '');
  if (raw.startsWith('@cf/')) {
    return raw;
  }
  const slug = ALIASES[raw] ?? (PUBLIC_MODELS.includes(raw) ? raw : null);
  if (!slug) {
    return raw;
  }
  return CHAINS[slug].free[0];
}

function toPublicModelId(model) {
  return PUBLIC_MODEL_BY_RAW[String(model || '')];
}

/**
 * Rebrands the model part of a stored composite ephemeral agent id
 * (`endpoint__model___sender`, optionally `____index`) for user-facing reads.
 * Real `agent_*` ids, unparseable values and already-public keys pass through
 * untouched; a concrete vendor id with no public key drops the attribution
 * (returns null) rather than leaking the raw id.
 */
function toPublicAgentId(agentId) {
  if (typeof agentId !== 'string' || agentId.startsWith('agent_')) {
    return agentId;
  }
  const parsed = parseEphemeralAgentId(agentId);
  if (!parsed) {
    return agentId;
  }
  const pub = toPublicModelId(parsed.model);
  if (pub) {
    return encodeEphemeralAgentId({ ...parsed, model: pub });
  }
  // shortcut: only @cf/ ids count as unmappable vendor ids; a future raw id
  // with another prefix would pass through and needs this check widened.
  if (parsed.model.startsWith('@cf/')) {
    return null;
  }
  return agentId;
}

module.exports = {
  routeModel,
  routeModelForTask,
  routeRequestModel,
  inferTaskLane,
  resolveModelChain,
  setModelAssignment,
  getModelAssignment,
  loadModelAssignments,
  isIndicText,
  CHAINS,
  PUBLIC_MODELS,
  MODEL_CATALOG,
  getModelCatalog,
  getModelMetadata,
  ALIASES,
  LANE_SLUGS,
  RAW_FAILOVER,
  FALLBACK,
  TIER_BUDGETS,
  resolvePublicModelKey,
  toPublicModelId,
  toPublicAgentId,
};
