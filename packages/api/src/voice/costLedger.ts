import type { VoiceTurnCost } from './types';

/**
 * Per-turn voice cost ledger (V-30).
 *
 * Estimates provider spend from the usage the session already measures and
 * hands one record per turn to the injected sink (Mongo/telemetry in wiring).
 * A daily spend accumulator feeds the anomaly/ceiling hook so a runaway
 * session or provider outage is surfaced instead of silently billed.
 */

export interface VoiceCostRates {
  sttPerSecond: Record<string, number>;
  llmPerToken: Record<string, number>;
  ttsPerChar: Record<string, number>;
}

/** Approximate USD list prices; overridable through `rates` in tests/ops. */
export const DEFAULT_VOICE_COST_RATES: VoiceCostRates = {
  sttPerSecond: {
    flux: 0.0001,
    nova: 0.0001,
    whisper: 0.00005,
    bhashini: 0.00002,
    default: 0.0001,
  },
  llmPerToken: {
    default: 0.0000005,
  },
  ttsPerChar: {
    aura: 0.000015,
    bhashini: 0.000005,
    ladder: 0.00001,
    default: 0.00001,
  },
};

function rateFor(table: Record<string, number>, key: string): number {
  return table[key] ?? table.default ?? 0;
}

export function estimateVoiceTurnCost(
  entry: Omit<VoiceTurnCost, 'estimatedUsd'>,
  rates: VoiceCostRates = DEFAULT_VOICE_COST_RATES,
): number {
  const stt = entry.sttSeconds * rateFor(rates.sttPerSecond, entry.sttProvider);
  const llm = entry.llmTokens * rateFor(rates.llmPerToken, entry.llmProvider);
  const tts = entry.ttsChars * rateFor(rates.ttsPerChar, entry.ttsProvider);
  return Math.round((stt + llm + tts) * 1e6) / 1e6;
}

export interface VoiceCostLedgerDeps {
  persist?: (record: VoiceTurnCost) => Promise<void> | void;
  getDailySpend?: (day: string) => Promise<number> | number;
  addDailySpend?: (day: string, usd: number) => Promise<void> | void;
  now?: () => number;
  rates?: VoiceCostRates;
  spendCeilingUsd?: number;
  anomalyThresholdUsd?: number;
  log?: (level: 'info' | 'warn' | 'error', message: string, meta?: Record<string, unknown>) => void;
  onAnomaly?: (event: {
    kind: 'turn' | 'daily-ceiling';
    record: VoiceTurnCost;
    dailySpendUsd: number;
    ceilingUsd: number;
  }) => void | Promise<void>;
}

export interface VoiceCostLedger {
  record(entry: Omit<VoiceTurnCost, 'estimatedUsd'>): Promise<VoiceTurnCost>;
}

export function createVoiceCostLedger(deps: VoiceCostLedgerDeps = {}): VoiceCostLedger {
  const now = deps.now ?? Date.now;
  const rates = deps.rates ?? DEFAULT_VOICE_COST_RATES;
  const ceiling = deps.spendCeilingUsd ?? 0;
  const anomalyThreshold = deps.anomalyThresholdUsd ?? 0;
  const memorySpend = new Map<string, number>();

  async function dailySpend(day: string): Promise<number> {
    if (deps.getDailySpend) {
      try {
        return await deps.getDailySpend(day);
      } catch {
        /* fall back to memory */
      }
    }
    return memorySpend.get(day) ?? 0;
  }

  async function addDaily(day: string, usd: number): Promise<number> {
    if (deps.addDailySpend) {
      try {
        await deps.addDailySpend(day, usd);
        return await dailySpend(day);
      } catch {
        /* fall back to memory */
      }
    }
    const next = (memorySpend.get(day) ?? 0) + usd;
    memorySpend.set(day, next);
    return next;
  }

  return {
    async record(entry) {
      const estimatedUsd = estimateVoiceTurnCost(entry, rates);
      const record: VoiceTurnCost = { ...entry, estimatedUsd };
      try {
        await deps.persist?.(record);
      } catch (err) {
        deps.log?.('warn', 'voice cost ledger persist failed', {
          error: (err as Error).message,
        });
      }
      const day = new Date(now()).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const dailySpendUsd = await addDaily(day, estimatedUsd);
      const turnAnomaly = anomalyThreshold > 0 && estimatedUsd >= anomalyThreshold;
      const ceilingHit = ceiling > 0 && dailySpendUsd >= ceiling;
      if (turnAnomaly || ceilingHit) {
        deps.log?.('warn', 'voice spend anomaly', {
          userId: record.userId,
          sessionId: record.sessionId,
          turnId: record.turnId,
          estimatedUsd,
          dailySpendUsd,
          ceilingUsd: ceiling,
        });
        try {
          await deps.onAnomaly?.({
            kind: ceilingHit ? 'daily-ceiling' : 'turn',
            record,
            dailySpendUsd,
            ceilingUsd: ceiling,
          });
        } catch {
          /* anomaly hook must never break a turn */
        }
      }
      return record;
    },
  };
}
