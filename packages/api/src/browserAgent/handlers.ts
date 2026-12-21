import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { BrowserAgentHandlers, BrowserAgentHandlersDeps, BrowserRunStatus } from './types';
import type { BrowserAgentConfigInput } from './config';
import type { ServerRequest } from '~/types/http';
import { resolveBrowserAgentSettings } from './config';
import { browserActionSchema } from './planner';
import { BROWSER_RUN_STATUSES } from './types';
import { BrowserAgentError } from './errors';

const AUTH_REQUIRED = 'Authentication required';
const UNAVAILABLE = 'browser_agent_unavailable';

const createRunSchema = z
  .object({
    goal: z.string().trim().min(1).max(4000),
    startUrl: z.string().trim().min(1).max(2048).optional(),
    actions: z.array(browserActionSchema).max(50).optional(),
  })
  .strict();

const decisionSchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const listQuerySchema = z.object({
  limit: z
    .union([z.string(), z.number()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === '') {
        return undefined;
      }
      const parsed = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
    }),
  status: z.enum(BROWSER_RUN_STATUSES).optional(),
});

function resolveUserId(req: ServerRequest): string | null {
  const userId = req.user?._id?.toString() ?? req.user?.id;
  return userId || null;
}

function readSettings(req: ServerRequest, env: Record<string, string | undefined>) {
  const appConfig = req.config as
    | { config?: { browserAgent?: BrowserAgentConfigInput } }
    | undefined;
  return resolveBrowserAgentSettings(appConfig?.config?.browserAgent, env);
}

function handleError(res: Response, error: unknown, context: string): Response {
  if (error instanceof BrowserAgentError) {
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  logger.error(`[browserAgent] Error ${context}`, error);
  return res.status(500).json({ error: `Error ${context}` });
}

/**
 * Express handlers for Browser Agent runs: auth, settings gate, strict payload
 * validation, and mapping typed domain errors (policy, state, timeout,
 * unavailable engine) onto status codes. All behavior lives in the injected
 * service; the route file only wires dependencies.
 */
export function createBrowserAgentHandlers(deps: BrowserAgentHandlersDeps): BrowserAgentHandlers {
  const { service } = deps;
  const env = deps.env ?? process.env;

  function gate(
    req: ServerRequest,
    res: Response,
  ): { userId: string; settings: ReturnType<typeof resolveBrowserAgentSettings> } | null {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(401).json({ error: AUTH_REQUIRED });
      return null;
    }
    const settings = readSettings(req, env);
    if (!settings.enabled) {
      res.status(503).json({ error: UNAVAILABLE, code: UNAVAILABLE });
      return null;
    }
    return { userId, settings };
  }

  async function createRun(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const parsed = createRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const detail = parsed.error.issues[0]?.message ?? 'Invalid run payload';
      return res.status(400).json({ error: `Invalid browser run payload: ${detail}` });
    }
    try {
      const run = await service.createRun({
        userId: gated.userId,
        settings: gated.settings,
        goal: parsed.data.goal,
        startUrl: parsed.data.startUrl,
        actions: parsed.data.actions,
      });
      return res.status(201).json(run);
    } catch (error) {
      return handleError(res, error, 'creating browser run');
    }
  }

  async function listRuns(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const parsed = listQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid browser run list query' });
    }
    try {
      const params: { limit?: number; status?: BrowserRunStatus } = {};
      if (parsed.data.limit !== undefined) {
        params.limit = parsed.data.limit;
      }
      if (parsed.data.status !== undefined) {
        params.status = parsed.data.status;
      }
      const runs = await service.listRuns(gated.userId, params);
      return res.status(200).json({ runs });
    } catch (error) {
      return handleError(res, error, 'listing browser runs');
    }
  }

  async function getRun(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const { id } = (req.params ?? {}) as { id?: string };
    try {
      const run = await service.getRun(gated.userId, id ?? '');
      if (!run) {
        return res.status(404).json({ error: 'Browser run not found', code: 'run_not_found' });
      }
      return res.status(200).json(run);
    } catch (error) {
      return handleError(res, error, 'fetching browser run');
    }
  }

  async function approveRun(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const parsed = decisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid approval payload' });
    }
    const { id } = (req.params ?? {}) as { id?: string };
    try {
      const run = await service.approveRun(gated.userId, id ?? '', parsed.data);
      return res.status(200).json(run);
    } catch (error) {
      return handleError(res, error, 'approving browser run');
    }
  }

  async function rejectRun(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const parsed = decisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid rejection payload' });
    }
    const { id } = (req.params ?? {}) as { id?: string };
    try {
      const run = await service.rejectRun(gated.userId, id ?? '', parsed.data);
      return res.status(200).json(run);
    } catch (error) {
      return handleError(res, error, 'rejecting browser run');
    }
  }

  async function cancelRun(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const { id } = (req.params ?? {}) as { id?: string };
    const body = (req.body ?? {}) as { reason?: unknown };
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : undefined;
    try {
      const run = await service.cancelRun(gated.userId, id ?? '', reason || undefined);
      return res.status(200).json(run);
    } catch (error) {
      return handleError(res, error, 'cancelling browser run');
    }
  }

  async function executeStep(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const { id, stepId } = (req.params ?? {}) as { id?: string; stepId?: string };
    if (!id || !stepId) {
      return res.status(400).json({ error: 'Run id and step id are required' });
    }
    const controller = new AbortController();
    const onClose = () => controller.abort();
    if (typeof res.on === 'function') {
      res.on('close', onClose);
    }
    try {
      const run = await service.executeStep({
        userId: gated.userId,
        runId: id,
        stepId,
        settings: gated.settings,
        signal: controller.signal,
      });
      return res.status(200).json(run);
    } catch (error) {
      return handleError(res, error, 'executing browser step');
    } finally {
      if (typeof res.off === 'function') {
        res.off('close', onClose);
      }
    }
  }

  async function getScreenshot(req: ServerRequest, res: Response): Promise<Response> {
    const gated = gate(req, res);
    if (!gated) {
      return res;
    }
    const { id, stepId } = (req.params ?? {}) as { id?: string; stepId?: string };
    if (!id || !stepId) {
      return res.status(400).json({ error: 'Run id and step id are required' });
    }
    try {
      const { buffer, contentType } = await service.getScreenshot(
        gated.userId,
        id,
        stepId,
        gated.settings,
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.status(200).send(buffer);
    } catch (error) {
      return handleError(res, error, 'loading screenshot');
    }
  }

  async function getStatus(req: ServerRequest, res: Response): Promise<Response> {
    const userId = resolveUserId(req);
    if (!userId) {
      return res.status(401).json({ error: AUTH_REQUIRED });
    }
    const settings = readSettings(req, env);
    try {
      const status = await service.getStatus(settings);
      return res.status(200).json(status);
    } catch (error) {
      return handleError(res, error, 'loading browser agent status');
    }
  }

  return {
    createRun,
    listRuns,
    getRun,
    approveRun,
    rejectRun,
    cancelRun,
    executeStep,
    getScreenshot,
    getStatus,
  };
}
