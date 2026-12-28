import type { CodingAgentService } from './service';
import type { CodingAgentTaskStep } from './types';
import { CodingAgentError } from './types';

type MinimalRequest = {
  user?: { id?: string } | null;
  body?: unknown;
};

type MinimalResponse = {
  status(code: number): MinimalResponse;
  json(body: unknown): MinimalResponse;
};

const ERROR_STATUS: Record<string, number> = {
  approval_required: 403,
  blocked: 403,
  forbidden: 403,
  invalid: 400,
  not_found: 404,
  limit_exceeded: 413,
  not_configured: 503,
  timeout: 504,
  failed: 500,
};

export function codingAgentErrorStatus(code: string): number {
  return ERROR_STATUS[code] ?? 500;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

export interface CodingAgentHttpDeps {
  service: CodingAgentService;
}

export function createCodingAgentHttpHandlers(deps: CodingAgentHttpDeps): {
  getStatus: (req: MinimalRequest, res: MinimalResponse) => Promise<MinimalResponse>;
  listTools: (req: MinimalRequest, res: MinimalResponse) => Promise<MinimalResponse>;
  executeTool: (req: MinimalRequest, res: MinimalResponse) => Promise<MinimalResponse>;
  runTask: (req: MinimalRequest, res: MinimalResponse) => Promise<MinimalResponse>;
} {
  function requireUser(req: MinimalRequest, res: MinimalResponse): string | null {
    const userId = req.user?.id;
    if (typeof userId !== 'string' || userId.length === 0) {
      res.status(401).json({ error: 'Authentication required', code: 'unauthorized' });
      return null;
    }
    return userId;
  }

  return {
    async getStatus(req, res) {
      if (requireUser(req, res) == null) return res;
      const status = await deps.service.getStatus();
      return res.status(200).json(status);
    },

    async listTools(req, res) {
      if (requireUser(req, res) == null) return res;
      const status = await deps.service.getStatus();
      return res.status(200).json({
        tools: status.tools,
        approvalRequiredTools: status.approvalRequiredTools,
      });
    },

    async executeTool(req, res) {
      const userId = requireUser(req, res);
      if (userId == null) return res;
      const body = isPlainObject(req.body) ? req.body : {};
      const name = typeof body.tool === 'string' ? body.tool : body.name;
      if (typeof name !== 'string' || name.length === 0) {
        return res.status(400).json({ ok: false, code: 'invalid', error: 'tool is required' });
      }
      const input = body.input === undefined ? {} : body.input;
      if (!isPlainObject(input)) {
        return res
          .status(400)
          .json({ ok: false, code: 'invalid', error: 'input must be an object' });
      }
      try {
        const result = await deps.service.executeTool({
          name,
          input,
          approved: body.approved === true,
          userId,
        });
        const status = result.ok ? 200 : codingAgentErrorStatus(String(result.code ?? 'failed'));
        return res.status(status).json(result);
      } catch (error) {
        if (error instanceof CodingAgentError) {
          return res.status(codingAgentErrorStatus(error.code)).json({
            ok: false,
            code: error.code,
            error: error.message,
          });
        }
        return res.status(500).json({ ok: false, code: 'failed', error: 'Coding agent failed' });
      }
    },

    async runTask(req, res) {
      const userId = requireUser(req, res);
      if (userId == null) return res;
      const body = isPlainObject(req.body) ? req.body : {};
      if (!Array.isArray(body.steps) || body.steps.length === 0) {
        return res.status(400).json({
          ok: false,
          code: 'invalid',
          error: 'steps must be a non-empty array',
        });
      }
      const steps: CodingAgentTaskStep[] = [];
      for (let index = 0; index < body.steps.length; index += 1) {
        const raw = body.steps[index];
        if (!isPlainObject(raw) || typeof raw.tool !== 'string') {
          return res.status(400).json({
            ok: false,
            code: 'invalid',
            error: `steps[${index}].tool is required`,
          });
        }
        if (raw.input !== undefined && !isPlainObject(raw.input)) {
          return res.status(400).json({
            ok: false,
            code: 'invalid',
            error: `steps[${index}].input must be an object`,
          });
        }
        steps.push({
          tool: raw.tool,
          input: (raw.input as Record<string, unknown> | undefined) ?? {},
          ...(typeof raw.approved === 'boolean' ? { approved: raw.approved } : {}),
        });
      }
      try {
        const result = await deps.service.runTask({
          steps,
          approved: body.approved === true,
          userId,
        });
        return res.status(200).json(result);
      } catch (error) {
        if (error instanceof CodingAgentError) {
          return res.status(codingAgentErrorStatus(error.code)).json({
            ok: false,
            code: error.code,
            error: error.message,
          });
        }
        return res
          .status(500)
          .json({ ok: false, code: 'failed', error: 'Coding agent task failed' });
      }
    },
  };
}
