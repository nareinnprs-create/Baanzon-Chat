import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

export interface ImageUsageCheckResult {
  used: number;
  limit: number;
}

export interface ImageUsageDeps {
  /**
   * Runs the same entitlement check the generation route enforces. When it is
   * absent or throws, the legacy tier cap and counter keep the meter working.
   */
  checkUsage?: (userId: string, req?: ServerRequest) => Promise<ImageUsageCheckResult>;
  /** Legacy daily image cap for the caller's plan. */
  tierCap: (userId: string, req?: ServerRequest) => Promise<number>;
  /** Legacy images already generated in the current IST day. */
  countToday: (userId: string, req?: ServerRequest) => Promise<number>;
}

/**
 * The dialog shows the cap the route will enforce. Reading it from the same
 * check the route runs keeps the meter honest instead of optimistic.
 */
export function createImageUsageHandler(deps: ImageUsageDeps): {
  getImageUsage: (req: ServerRequest, res: Response) => Promise<Response>;
} {
  async function getImageUsage(req: ServerRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    try {
      if (deps.checkUsage) {
        try {
          const { used, limit } = await deps.checkUsage(userId, req);
          return res.status(200).json({ used, cap: limit });
        } catch (error) {
          logger.warn(
            '[ImageUsage] Entitlement check failed, falling back to legacy usage:',
            error,
          );
        }
      }
      const [cap, used] = await Promise.all([
        deps.tierCap(userId, req),
        deps.countToday(userId, req),
      ]);
      return res.status(200).json({ used, cap });
    } catch (error) {
      logger.error('[ImageUsage] Error reading image usage:', error);
      return res.status(500).json({ message: 'Failed to read image usage' });
    }
  }

  return { getImageUsage };
}
