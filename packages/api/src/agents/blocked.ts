import { logger } from '@librechat/data-schemas';
import { isEphemeralAgentId } from 'librechat-data-provider';
import type { RequestHandler } from 'express';
import type { ServerRequest } from '~/types/http';
import { resolveModelSpecForEndpoint } from '../modelSpecs';

export interface BlockedAgentStore {
  isBlocked(params: { userId: string; agentId: string }): Promise<boolean>;
}

function collectAgentIds(req: ServerRequest): string[] {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ids = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim().length > 0 && !isEphemeralAgentId(value)) {
      ids.add(value.trim());
    }
  };

  add(body.agent_id);
  const addedConvo = body.addedConvo;
  if (addedConvo && typeof addedConvo === 'object' && !Array.isArray(addedConvo)) {
    add((addedConvo as Record<string, unknown>).agent_id);
  }

  const modelSpecs = req.config?.modelSpecs;
  if (modelSpecs?.enforce && typeof body.spec === 'string' && typeof body.endpoint === 'string') {
    const resolution = resolveModelSpecForEndpoint({
      modelSpecs: modelSpecs as Parameters<typeof resolveModelSpecForEndpoint>[0]['modelSpecs'],
      spec: body.spec,
      endpoint: body.endpoint,
    });
    if ('modelSpec' in resolution) {
      add(resolution.modelSpec.preset?.agent_id);
    }
  }

  return [...ids];
}

/**
 * Rejects chat turns that reference a marketplace agent the caller has blocked.
 * Store read errors fail open, matching the agent list handler: a broken block
 * lookup must not take chat down for everyone.
 */
export function createBlockedAgentGuard(deps: BlockedAgentStore): RequestHandler {
  return async function rejectBlockedAgent(req, res, next) {
    const serverReq = req as ServerRequest;
    const userId = serverReq.user?.id ?? serverReq.user?._id?.toString?.();
    if (!userId) {
      return next();
    }
    const agentIds = collectAgentIds(serverReq);
    if (agentIds.length === 0) {
      return next();
    }
    try {
      const results = await Promise.all(
        agentIds.map(async (agentId) => ({
          agentId,
          blocked: await deps.isBlocked({ userId, agentId }),
        })),
      );
      const blocked = results.find((result) => result.blocked);
      if (blocked) {
        res.status(403).json({
          error: 'This agent is blocked',
          message: 'This agent is blocked',
          code: 'AGENT_BLOCKED',
          agentId: blocked.agentId,
        });
        return;
      }
    } catch (error) {
      logger.warn(
        '[agents] Failed to check blocked agents',
        error instanceof Error ? error.message : String(error),
      );
    }
    return next();
  };
}
