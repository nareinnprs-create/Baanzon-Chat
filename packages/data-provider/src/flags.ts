import { z } from 'zod';

/**
 * The fixed flag registry. Flags are shipped features a deploy can kill, so the
 * set is closed: a new flag is a code change here, not a free-form store key.
 */
export const FEATURE_FLAG_KEYS = [
  'workspace.projects',
  'deepResearch.ui',
  'workflow.builder',
  'voice.realtime',
  'voice.webrtc',
  'voice.visual',
  'voice.tools',
  'voice.provider.flux',
  'voice.provider.nova',
  'voice.provider.aura',
  'voice.provider.bhashini',
  'voice.provider.opraiz',
  'voice.provider.whisper',
] as const;

export type TFeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

export type TFeatureFlagMap = Record<TFeatureFlagKey, boolean>;

/** Override scopes: `global` covers the whole deployment, `organization` covers one org. */
export type TFeatureFlagScope = 'global' | 'organization';

export const FEATURE_FLAG_SCOPES = ['global', 'organization'] as const;

/**
 * Seed defaults — they reproduce today's behavior: every seeded feature ships
 * enabled until a config lever or a DB override says otherwise.
 */
export const FEATURE_FLAG_DEFAULTS: TFeatureFlagMap = {
  'workspace.projects': true,
  'deepResearch.ui': true,
  'workflow.builder': true,
  /** Voice Mode kill switches. Defaults mirror today's WebSocket transport. */
  'voice.realtime': true,
  /** WebRTC SFU lane is blocked on external approvals, so it ships off. */
  'voice.webrtc': false,
  'voice.visual': true,
  /** Voice tools are not live in the session yet; opt in when they land. */
  'voice.tools': false,
  'voice.provider.flux': true,
  'voice.provider.nova': true,
  'voice.provider.aura': true,
  'voice.provider.bhashini': true,
  'voice.provider.opraiz': true,
  'voice.provider.whisper': true,
};

/**
 * Per-name config levers (baanzon.yaml `featureFlags.*`), one entry per flag
 * name. Defaults reproduce today: every flag on.
 */
export const featureFlagsConfigSchema = z
  .object({
    'workspace.projects': z.boolean().default(true),
    'deepResearch.ui': z.boolean().default(true),
    'workflow.builder': z.boolean().default(true),
    'voice.realtime': z.boolean().default(true),
    'voice.webrtc': z.boolean().default(false),
    'voice.visual': z.boolean().default(true),
    'voice.tools': z.boolean().default(false),
    'voice.provider.flux': z.boolean().default(true),
    'voice.provider.nova': z.boolean().default(true),
    'voice.provider.aura': z.boolean().default(true),
    'voice.provider.bhashini': z.boolean().default(true),
    'voice.provider.opraiz': z.boolean().default(true),
    'voice.provider.whisper': z.boolean().default(true),
  })
  .strict()
  /** `featureFlags` itself is optional: every flag falls back to its shipped
   *  default, matching configs that predate the block. */
  .default(FEATURE_FLAG_DEFAULTS);

export type FeatureFlagsConfig = z.infer<typeof featureFlagsConfigSchema>;

/** `GET /api/flags` response — the map resolved for the requesting caller. */
export type TFeatureFlagsResponse = {
  flags: TFeatureFlagMap;
};

/** `PUT /api/flags/:key` body. */
export type TSetFeatureFlagRequest = {
  value: boolean;
  scope?: TFeatureFlagScope;
  scopeId?: string;
};

/** A stored override row, scoped. */
export type TFeatureFlagOverride = {
  key: string;
  scope: TFeatureFlagScope;
  scopeId?: string | null;
  value: boolean;
};
