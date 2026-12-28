/**
 * Client mirror of the server modelRouter catalog metadata (lanes, fallback
 * chain, relative cost/latency) used for the picker's auto-route and
 * thinking-effort controls. Vendor ids stay server-side.
 */
export type EffortLevel = 'auto' | 'low' | 'medium' | 'high';

export const EFFORT_LEVELS: EffortLevel[] = ['auto', 'low', 'medium', 'high'];

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  auto: 'Auto',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export function normalizeEffort(raw: unknown): EffortLevel {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (value === 'low' || value === 'medium' || value === 'high') {
    return value;
  }
  return 'auto';
}

/** Maps the UI effort choice to the existing request `reasoning_effort` param. */
export function toReasoningEffort(raw: unknown): 'low' | 'medium' | 'high' | undefined {
  const effort = normalizeEffort(raw);
  return effort === 'auto' ? undefined : effort;
}

export type RouteLaneKey = 'auto' | 'fast' | 'reasoning' | 'code' | 'vision';

export const LANE_LABELS: Record<RouteLaneKey, string> = {
  auto: 'Auto',
  fast: 'Fast',
  reasoning: 'Reasoning',
  code: 'Code',
  vision: 'Vision',
};

export type ModelRouteMeta = {
  slug: string;
  label: string;
  lane: RouteLaneKey;
  lanes: string[];
  costTier: 'low' | 'medium' | 'high';
  estimatedLatencyMs: number;
  fallbackChain: string[];
};

const ALIASES: Record<string, string> = {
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

export const MODEL_ROUTE_CATALOG: Record<string, ModelRouteMeta> = {
  'baanzon-intelligence': {
    slug: 'baanzon-intelligence',
    label: 'Baanzon Intelligence',
    lane: 'auto',
    lanes: ['balanced'],
    costTier: 'medium',
    estimatedLatencyMs: 1200,
    fallbackChain: ['baanzon-intelligence', 'baanzon-swift'],
  },
  'baanzon-reasoning': {
    slug: 'baanzon-reasoning',
    label: 'Baanzon Deep Reasoning',
    lane: 'reasoning',
    lanes: ['reasoning'],
    costTier: 'high',
    estimatedLatencyMs: 2600,
    fallbackChain: ['baanzon-reasoning', 'baanzon-intelligence'],
  },
  'baanzon-code': {
    slug: 'baanzon-code',
    label: 'Baanzon Code',
    lane: 'code',
    lanes: ['coding'],
    costTier: 'medium',
    estimatedLatencyMs: 1400,
    fallbackChain: ['baanzon-code', 'baanzon-intelligence'],
  },
  'baanzon-swift': {
    slug: 'baanzon-swift',
    label: 'Baanzon Swift',
    lane: 'fast',
    lanes: ['fast'],
    costTier: 'low',
    estimatedLatencyMs: 600,
    fallbackChain: ['baanzon-swift', 'baanzon-intelligence'],
  },
  'baanzon-vision': {
    slug: 'baanzon-vision',
    label: 'Baanzon Vision',
    lane: 'vision',
    lanes: ['vision'],
    costTier: 'medium',
    estimatedLatencyMs: 1800,
    fallbackChain: ['baanzon-vision', 'baanzon-intelligence'],
  },
};

export const AUTO_ROUTE_META: ModelRouteMeta = MODEL_ROUTE_CATALOG['baanzon-intelligence'];

/** Resolves a selected model/spec slug (or 'auto'/empty) to route metadata. */
export function resolveRouteMeta(modelOrSpec: string | null | undefined): ModelRouteMeta | null {
  const raw = String(modelOrSpec ?? '').trim();
  if (!raw || raw.toLowerCase() === 'auto') {
    return AUTO_ROUTE_META;
  }
  const slug = MODEL_ROUTE_CATALOG[raw] ? raw : ALIASES[raw];
  if (!slug) {
    return null;
  }
  return MODEL_ROUTE_CATALOG[slug];
}

export function routeBadgeLabel(meta: ModelRouteMeta | null): string {
  return LANE_LABELS[meta?.lane ?? 'auto'];
}

export function fallbackChainLabels(meta: ModelRouteMeta | null): string[] {
  const chain = meta?.fallbackChain ?? AUTO_ROUTE_META.fallbackChain;
  return chain.map((slug) => MODEL_ROUTE_CATALOG[slug]?.label ?? slug);
}

export function costLatencyLabel(meta: ModelRouteMeta | null): string {
  if (!meta) {
    return '';
  }
  return `${meta.costTier} cost · ~${(meta.estimatedLatencyMs / 1000).toFixed(1)}s`;
}
