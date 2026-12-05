import { logger } from '@librechat/data-schemas';
import { DEFAULT_BRAND_KIT, normalizeBrandKit } from 'librechat-data-provider';
import type { BrandKit } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

export interface BrandKitHandlersDeps {
  getBrandKit: (userId: string) => Promise<BrandKit | null>;
  setBrandKit: (params: { userId: string; kit: BrandKit }) => Promise<BrandKit>;
  resetBrandKit: (userId: string) => Promise<void>;
}

/**
 * GET always returns a complete kit: the account's own record, or the shipped
 * defaults when none is stored. Callers never merge, so Images templates and the
 * PDF renderer cannot disagree about which colour is in force.
 */
export function createBrandKitHandlers(deps: BrandKitHandlersDeps): {
  getBrandKit: (req: ServerRequest, res: Response) => Promise<Response>;
  updateBrandKit: (req: ServerRequest, res: Response) => Promise<Response>;
  resetBrandKit: (req: ServerRequest, res: Response) => Promise<Response>;
} {
  async function getBrandKit(req: ServerRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    try {
      const stored = await deps.getBrandKit(userId);
      const validated = normalizeBrandKit(stored ?? {});
      const kit = validated.ok ? validated.kit : DEFAULT_BRAND_KIT;
      return res.status(200).json({ ...kit, isDefault: stored == null });
    } catch (error) {
      logger.error('[BrandKit] Error reading brand kit:', error);
      return res.status(500).json({ message: 'Failed to read brand kit' });
    }
  }

  async function updateBrandKit(req: ServerRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const validated = normalizeBrandKit(req.body);
    if (!validated.ok) {
      return res.status(400).json({ code: 'INVALID_BRAND_KIT', message: validated.message });
    }
    try {
      const kit = await deps.setBrandKit({ userId, kit: validated.kit });
      return res.status(200).json({ ...kit, isDefault: false });
    } catch (error) {
      logger.error('[BrandKit] Error saving brand kit:', error);
      return res.status(500).json({ message: 'Failed to save brand kit' });
    }
  }

  async function resetBrandKit(req: ServerRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    try {
      await deps.resetBrandKit(userId);
      return res.status(200).json({ ...DEFAULT_BRAND_KIT, isDefault: true });
    } catch (error) {
      logger.error('[BrandKit] Error resetting brand kit:', error);
      return res.status(500).json({ message: 'Failed to reset brand kit' });
    }
  }

  return { getBrandKit, updateBrandKit, resetBrandKit };
}
