import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

/** One capped action, as the pricing page shows it. */
export interface UsageMeterRow {
  /** Counter key family: `messages`, `images`, `voice`. */
  resource: 'messages' | 'images' | 'voice';
  /** Units consumed in the current day bucket. */
  used: number;
  /** `null` means the plan sets no cap, which the product treats as unlimited. */
  limit: number | null;
  /** Rendered after the numbers. */
  unit: string;
}

export interface UsageMetersDeps {
  /** Resolved plan/tier for the caller (`free`, `lite`, `pro`, `enterprise`). */
  planFor: (userId: string) => Promise<string>;
  /** Reads one `usage_counters` bucket by its exact key. */
  countFor: (key: string) => Promise<number>;
  /** Daily image cap for a plan. */
  imageCap: (plan: string) => number;
  /** Daily voice allowance for a plan, in minutes. */
  voiceMinutes: (plan: string) => number;
  /** The same Asia/Kolkata day bucket the enforcement routes meter against. */
  day?: (now: Date) => string;
  now?: () => Date;
}

/**
 * The pricing meter, read from the counters the routes actually enforce.
 *
 * A meter that recomputes its own totals drifts from what the product does, so
 * every number here comes from the same `usage_counters` row the route checks,
 * and every cap from the same table the route applies. Messages are counted but
 * uncapped on every current plan, so they report `limit: null`.
 */
export function createUsageMetersHandler(deps: UsageMetersDeps): {
  getUsageMeters: (req: ServerRequest, res: Response) => Promise<Response>;
} {
  const now = deps.now ?? (() => new Date());
  const day =
    deps.day ?? ((at: Date) => at.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));

  async function getUsageMeters(req: ServerRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    try {
      const bucket = day(now());
      const plan = String(await deps.planFor(userId)).toLowerCase();
      const [messages, images, voiceSeconds] = await Promise.all([
        deps.countFor(`${userId}:${bucket}`),
        deps.countFor(`img:${userId}:${bucket}`),
        deps.countFor(`voice:${userId}:${bucket}`),
      ]);

      const meters: UsageMeterRow[] = [
        { resource: 'messages', used: messages, limit: null, unit: 'messages' },
        { resource: 'images', used: images, limit: deps.imageCap(plan), unit: 'images' },
        {
          resource: 'voice',
          used: Math.round(voiceSeconds / 60),
          limit: deps.voiceMinutes(plan),
          unit: 'min',
        },
      ];

      return res.status(200).json({ plan, day: bucket, meters });
    } catch (error) {
      logger.error('[UsageMeters] Error reading usage meters:', error);
      return res.status(500).json({ message: 'Failed to read usage meters' });
    }
  }

  return { getUsageMeters };
}
