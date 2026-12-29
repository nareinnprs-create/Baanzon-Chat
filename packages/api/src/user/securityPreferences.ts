import { logger } from '@librechat/data-schemas';
import type { IUser } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';

type SecurityPreferencesRequest = Omit<ServerRequest, 'body' | 'user'> & {
  body: { loginAlerts?: unknown };
  user?: IUser;
};

export interface SecurityPreferencesHandlerDeps {
  getUserById: (
    userId: string,
    fieldsToSelect?: string | string[] | null,
  ) => Promise<Pick<IUser, 'loginAlerts'> | null>;
  setUserLoginAlerts: (userId: string, loginAlerts: boolean) => Promise<IUser | null>;
}

export interface SecurityPreferencesHandlers {
  getLoginAlerts: (req: SecurityPreferencesRequest, res: Response) => Promise<Response>;
  updateLoginAlerts: (req: SecurityPreferencesRequest, res: Response) => Promise<Response>;
}

/** Server-persisted login-alert email preference (defaults to enabled). */
export function createSecurityPreferencesHandlers(
  deps: SecurityPreferencesHandlerDeps,
): SecurityPreferencesHandlers {
  async function getLoginAlerts(req: SecurityPreferencesRequest, res: Response): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    try {
      const user = await deps.getUserById(userId, 'loginAlerts');
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      return res.status(200).json({ loginAlerts: user.loginAlerts !== false });
    } catch (error) {
      logger.error('[SecurityPreferences] Error reading login alerts:', error);
      return res.status(500).json({ message: 'Failed to read security preferences' });
    }
  }

  async function updateLoginAlerts(
    req: SecurityPreferencesRequest,
    res: Response,
  ): Promise<Response> {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const loginAlerts = req.body?.loginAlerts;
    if (typeof loginAlerts !== 'boolean') {
      return res.status(400).json({ message: 'loginAlerts must be a boolean' });
    }
    try {
      const updated = await deps.setUserLoginAlerts(userId, loginAlerts);
      if (!updated) {
        return res.status(404).json({ message: 'User not found' });
      }
      return res.status(200).json({ loginAlerts: updated.loginAlerts !== false });
    } catch (error) {
      logger.error('[SecurityPreferences] Error updating login alerts:', error);
      return res.status(500).json({ message: 'Failed to update security preferences' });
    }
  }

  return { getLoginAlerts, updateLoginAlerts };
}
