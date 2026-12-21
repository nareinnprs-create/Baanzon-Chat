import path from 'node:path';

export interface BrowserAgentSettings {
  enabled: boolean;
  allowedOrigins: string[];
  allowPrivateNetwork: boolean;
  maxSteps: number;
  stepTimeoutMs: number;
  runTimeoutMs: number;
  maxOutputChars: number;
  screenshotDir: string;
  headless: boolean;
}

export interface BrowserAgentConfigInput {
  enabled?: boolean;
  allowedOrigins?: string[];
  allowPrivateNetwork?: boolean;
  maxSteps?: number;
  stepTimeoutMs?: number;
  runTimeoutMs?: number;
  maxOutputChars?: number;
  screenshotDir?: string;
  headless?: boolean;
}

const LIMITS = {
  maxSteps: { min: 1, max: 50, fallback: 20 },
  stepTimeoutMs: { min: 100, max: 120000, fallback: 15000 },
  runTimeoutMs: { min: 1000, max: 600000, fallback: 120000 },
  maxOutputChars: { min: 500, max: 200000, fallback: 20000 },
} as const;

function defaultScreenshotDir(): string {
  return path.join(process.cwd(), 'uploads', 'browser-agent');
}

function clampInt(value: unknown, limits: { min: number; max: number; fallback: number }): number {
  let parsed = NaN;
  if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string') {
    parsed = Number(value);
  }
  if (!Number.isFinite(parsed)) {
    return limits.fallback;
  }
  return Math.min(limits.max, Math.max(limits.min, Math.floor(parsed)));
}

function parseBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return undefined;
}

function parseOrigins(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const origins = value
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    return [...new Set(origins)];
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const origins = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return [...new Set(origins)];
}

/**
 * Resolves Browser Agent settings from the per-request `browserAgent` config
 * block, then environment variables, then safe defaults. Private network
 * access and origin allowlisting are deny-by-default: an unconfigured
 * deployment cannot navigate anywhere until `allowedOrigins` is set.
 */
export function resolveBrowserAgentSettings(
  config?: BrowserAgentConfigInput | null,
  env: Record<string, string | undefined> = process.env,
): BrowserAgentSettings {
  const raw = config != null && typeof config === 'object' ? config : {};
  const allowedOrigins =
    raw.allowedOrigins !== undefined
      ? (parseOrigins(raw.allowedOrigins) ?? [])
      : (parseOrigins(env.BROWSER_AGENT_ALLOWED_ORIGINS) ?? []);
  const screenshotDir =
    (typeof raw.screenshotDir === 'string' && raw.screenshotDir.trim()) ||
    (typeof env.BROWSER_AGENT_SCREENSHOT_DIR === 'string' &&
      env.BROWSER_AGENT_SCREENSHOT_DIR.trim()) ||
    defaultScreenshotDir();

  return {
    enabled: raw.enabled ?? parseBoolean(env.BROWSER_AGENT_ENABLED) ?? true,
    allowedOrigins,
    allowPrivateNetwork:
      raw.allowPrivateNetwork ?? parseBoolean(env.BROWSER_AGENT_ALLOW_PRIVATE_NETWORK) ?? false,
    maxSteps: clampInt(raw.maxSteps ?? env.BROWSER_AGENT_MAX_STEPS, LIMITS.maxSteps),
    stepTimeoutMs: clampInt(
      raw.stepTimeoutMs ?? env.BROWSER_AGENT_STEP_TIMEOUT_MS,
      LIMITS.stepTimeoutMs,
    ),
    runTimeoutMs: clampInt(
      raw.runTimeoutMs ?? env.BROWSER_AGENT_RUN_TIMEOUT_MS,
      LIMITS.runTimeoutMs,
    ),
    maxOutputChars: clampInt(
      raw.maxOutputChars ?? env.BROWSER_AGENT_MAX_OUTPUT_CHARS,
      LIMITS.maxOutputChars,
    ),
    screenshotDir: path.resolve(screenshotDir),
    headless: raw.headless ?? parseBoolean(env.BROWSER_AGENT_HEADLESS) ?? true,
  };
}
