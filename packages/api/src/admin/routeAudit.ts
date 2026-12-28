import { logger as defaultLogger } from '@librechat/data-schemas';
import type {
  AuditAction,
  AuditActor,
  AuditMetadata,
  AuditOutcome,
  AuditSeverity,
  AuditTarget,
  RecordAuditEntryInput,
} from '@librechat/data-schemas';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildAuditContext } from './context';

export interface RouteAuditActor {
  type?: AuditActor['type'];
  id?: string;
  name?: string;
}

export interface RouteAuditConfig {
  recordAuditEntry: (input: RecordAuditEntryInput) => Promise<unknown>;
  action: AuditAction | ((req: ServerRequest, res: Response, body: unknown) => AuditAction);
  target: AuditTarget | ((req: ServerRequest, res: Response, body: unknown) => AuditTarget);
  metadata?: (req: ServerRequest, res: Response, body: unknown) => AuditMetadata | undefined;
  severity?: AuditSeverity | ((outcome: AuditOutcome) => AuditSeverity);
  actor?: (req: ServerRequest) => RouteAuditActor | null;
  tenantId?: (req: ServerRequest) => string | undefined;
  logger?: Pick<typeof defaultLogger, 'error' | 'warn'>;
}

function resolveOutcome(status: number): AuditOutcome {
  if (status === 401 || status === 403) {
    return 'denied';
  }
  if (status >= 400) {
    return 'failure';
  }
  return 'success';
}

function resolveActor(req: ServerRequest): AuditActor {
  const user = req.user;
  const id = user?.id ?? user?._id?.toString?.();
  const email = typeof req.body?.email === 'string' ? req.body.email.slice(0, 254) : undefined;
  const name = user?.name || user?.username || user?.email || id || email || 'anonymous';
  return {
    type: 'user',
    ...(id ? { id } : {}),
    name,
  };
}

/**
 * Records one audit entry around a route handler, driven by the response status.
 * Runs before the response is flushed so callers can rely on the row existing;
 * audit failures are logged and never break the request (fail-open).
 */
export function createRouteAudit(config: RouteAuditConfig): RequestHandler {
  const log = config.logger ?? defaultLogger;

  return (rawReq: Request, res: Response, next: NextFunction) => {
    const req = rawReq as unknown as ServerRequest;
    let recorded = false;
    const originalJson = res.json.bind(res);
    const originalSend = res.send.bind(res);
    const originalEnd = res.end.bind(res);

    const record = async (body: unknown) => {
      const outcome = resolveOutcome(res.statusCode ?? 200);
      const defaultActor = resolveActor(req);
      const actorOverride = config.actor?.(req);
      const actorId = actorOverride?.id ?? defaultActor.id;
      const actor: AuditActor = {
        type: actorOverride?.type ?? defaultActor.type,
        ...(actorId ? { id: actorId } : {}),
        name: actorOverride?.name ?? defaultActor.name,
      };
      const tenantId = config.tenantId ? config.tenantId(req) : req.user?.tenantId;
      const action =
        typeof config.action === 'function' ? config.action(req, res, body) : config.action;
      const target =
        typeof config.target === 'function' ? config.target(req, res, body) : config.target;
      const metadata = config.metadata?.(req, res, body);
      const severity =
        typeof config.severity === 'function'
          ? config.severity(outcome)
          : (config.severity ?? (outcome === 'success' ? 'info' : 'warning'));
      const input: RecordAuditEntryInput = {
        action,
        outcome,
        severity,
        actor,
        target,
        context: buildAuditContext(req),
        ...(metadata && Object.keys(metadata).length > 0 ? { metadata } : {}),
        ...(tenantId && tenantId.trim() !== '' ? { tenantId } : {}),
      };
      try {
        await config.recordAuditEntry(input);
      } catch (error) {
        log.error('[audit] Failed to record route audit entry:', error);
      }
    };

    const finish = (body: unknown, send: () => unknown) => {
      if (recorded) {
        return send();
      }
      recorded = true;
      void record(body)
        .catch(() => undefined)
        .finally(() => {
          try {
            send();
          } catch (error) {
            log.error('[audit] Failed to flush response after audit:', error);
          }
        });
      return res;
    };

    res.json = (body?: unknown) => finish(body, () => originalJson(body)) as Response;
    res.send = (body?: unknown) => finish(body, () => originalSend(body)) as Response;
    res.end = ((...args: unknown[]) =>
      finish(args[0], () =>
        (originalEnd as (...a: unknown[]) => unknown)(...args),
      )) as Response['end'];

    next();
  };
}
