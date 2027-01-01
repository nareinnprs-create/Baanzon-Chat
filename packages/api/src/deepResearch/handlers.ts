/* eslint-disable no-nested-ternary */
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import {
  DEEP_RESEARCH_STREAM_EVENT,
  DEEP_RESEARCH_UNAVAILABLE_CODE,
} from 'librechat-data-provider';
import type {
  TDeepResearchPlan,
  TDeepResearchReport,
  TDeepResearchScope,
} from 'librechat-data-provider';
import type { Response } from 'express';
import type {
  DeepResearchEmittedEvent,
  DeepResearchHandlersDeps,
  DeepResearchHandlers,
  DeepResearchPlanInput,
} from './types';
import type { ServerRequest } from '~/types/http';
import {
  reportToJson,
  reportToMarkdown,
  validateReportCitations,
  type DeepResearchCitationIssue,
} from './report';
import { DeepResearchUnsupportedError } from './types';
import { resolveDeepResearchSettings } from './config';

const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

const AUTH_REQUIRED = 'Authentication required';
const INVALID_TOPIC = 'topic is required as a non-empty string';
const INVALID_RUN_PARAMS = 'topic, stepId, title and query are required as non-empty strings';
const INVALID_PLAN = 'plan requires a topic and at least one step with id, title and query';
const INVALID_ASK = 'report and question are required';
const INVALID_EXPORT = 'report and format (markdown or json) are required';

const topicSchema = z.string().trim().min(1).max(500);

const planRequestSchema = z.object({
  topic: topicSchema,
  /** Optional: an unknown template id falls back to the default plan shape. */
  templateId: z.string().trim().max(40).optional(),
  /** Where/how to look; every field optional so an older client still plans. */
  scope: z
    .object({
      region: z.string().trim().max(40).optional(),
      dateRange: z.enum(['any', 'year', 'month']).optional(),
      depth: z.enum(['quick', 'standard', 'deep']).optional(),
      language: z.string().trim().max(20).optional(),
    })
    .optional(),
});

const runParamsSchema = z.object({
  topic: topicSchema,
  stepId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  query: z.string().trim().min(1).max(4000),
});

const citationSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(1000),
  url: z.string().max(2048).optional(),
  snippet: z.string().max(8000).optional(),
});

const reportStepSchema = z.object({
  id: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  query: z.string().trim().min(1).max(4000),
  detail: z.string().max(100000).optional(),
  error: z.string().max(2000).optional(),
  status: z.enum(['pending', 'running', 'paused', 'completed', 'failed', 'skipped']).optional(),
  progress: z.number().min(0).max(1).optional(),
  citations: citationSchema.array().max(200).optional(),
});

const stepCursorSchema = z.object({
  activeStepId: z.string().trim().max(200).nullable().optional(),
  completedStepIds: z.array(z.string().trim().max(200)).max(64).optional(),
  updatedAt: z.string().max(100).optional(),
});

const reportRequestSchema = z.object({
  /** Existing saved run to update instead of creating a duplicate. */
  runId: z.string().trim().max(200).optional(),
  plan: z.object({
    id: z.string().min(1).max(200).optional(),
    topic: topicSchema,
    steps: reportStepSchema.array().min(1).max(64),
  }),
});

/**
 * The report arrives from our own client, so it is shape-checked only loosely;
 * the question is what a user types, and that is bounded.
 */
const askRequestSchema = z.object({
  report: z.object({
    title: z.string().max(500),
    summary: z.string().max(20000).optional(),
    sections: z
      .array(
        z.object({
          id: z.string().max(200),
          heading: z.string().max(500),
          body: z.string().max(20000),
        }),
      )
      .max(64),
  }),
  question: z.string().trim().min(1).max(2000),
});

const exportRequestSchema = z.object({
  format: z.enum(['markdown', 'md', 'json']).optional(),
  strict: z.boolean().optional(),
  report: z.object({
    planId: z.string().max(200).optional(),
    title: z.string().trim().min(1).max(500),
    summary: z.string().max(20000).optional(),
    sections: z
      .array(
        z.object({
          id: z.string().max(200),
          heading: z.string().max(500),
          body: z.string().max(100000),
          citations: citationSchema.array().max(200).optional(),
        }),
      )
      .max(64),
    citations: citationSchema.array().max(500).optional(),
    generatedAt: z.string().max(100).optional(),
  }),
});

const reportPayloadSchema = z.object({
  planId: z.string().max(200).optional(),
  title: z.string().trim().min(1).max(500),
  summary: z.string().max(20000).optional(),
  sections: z
    .array(
      z.object({
        id: z.string().max(200),
        heading: z.string().max(500),
        body: z.string().max(100000),
        citations: citationSchema.array().max(200).optional(),
      }),
    )
    .max(64),
  citations: citationSchema.array().max(500).optional(),
  generatedAt: z.string().max(100).optional(),
});

const saveRunSchema = z.object({
  topic: topicSchema,
  templateId: z.string().trim().max(40).optional(),
  scope: z
    .object({
      region: z.string().trim().max(40).optional(),
      dateRange: z.enum(['any', 'year', 'month']).optional(),
      depth: z.enum(['quick', 'standard', 'deep']).optional(),
      language: z.string().trim().max(20).optional(),
    })
    .optional(),
  status: z.string().trim().max(40).optional(),
  plan: z
    .object({
      id: z.string().min(1).max(200).optional(),
      topic: topicSchema,
      steps: reportStepSchema.array().min(1).max(64),
    })
    .optional(),
  report: reportPayloadSchema.optional(),
  stepCursor: stepCursorSchema.optional(),
});

const updateRunSchema = saveRunSchema.partial();

const RUN_HISTORY_UNAVAILABLE = 'Deep research run history is not configured';

function resolveUserId(req: ServerRequest): string | null {
  const user = req.user;
  if (!user) {
    return null;
  }
  const userId = user._id?.toString() ?? user.id;
  return userId || null;
}

const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError';

/**
 * Express handlers for the Deep Research backend, mirroring the projects
 * handlers: everything is resolved through the injected runner, inputs are
 * validated before it is touched, and the config lever (`deepResearch.enabled`,
 * default true) degrades every route to 503 with the wire's unavailable code so
 * the client falls back to its in-memory executor.
 */
export function createDeepResearchHandlers(deps: DeepResearchHandlersDeps): DeepResearchHandlers {
  const { runner } = deps;

  function notifyCitationIssues(report: TDeepResearchReport): DeepResearchCitationIssue[] {
    const issues = validateReportCitations(report);
    if (issues.length > 0) {
      logger.warn('[deepResearch] Citation validation found issues', {
        count: issues.length,
        codes: Array.from(new Set(issues.map((issue) => issue.code))),
      });
    }
    try {
      deps.onCitationIssues?.(issues, report);
    } catch (error) {
      logger.warn('[deepResearch] onCitationIssues hook failed', error);
    }
    return issues;
  }

  function gate(req: ServerRequest, res: Response): { userId: string } | null {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(401).json({ error: AUTH_REQUIRED });
      return null;
    }
    const settings = resolveDeepResearchSettings(req.config?.config?.deepResearch);
    if (!settings.enabled) {
      res.status(503).json({ error: DEEP_RESEARCH_UNAVAILABLE_CODE });
      return null;
    }
    return { userId };
  }

  async function createPlan(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    const parsed = planRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: INVALID_TOPIC });
    }

    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const planInput: DeepResearchPlanInput = { topic: parsed.data.topic };
      if (parsed.data.templateId) {
        planInput.templateId = parsed.data.templateId;
      }
      if (parsed.data.scope) {
        planInput.scope = parsed.data.scope as TDeepResearchScope;
      }
      const plan = await runner.createPlan(planInput, controller.signal);
      return res.status(200).json(plan);
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      if (error instanceof DeepResearchUnsupportedError) {
        return res.status(422).json({ error: error.message });
      }
      logger.error('[deepResearch] Error creating plan', error);
      return res.status(500).json({ error: 'Error creating plan' });
    }
  }

  async function runStep(req: ServerRequest, res: Response): Promise<Response | void> {
    if (!gate(req, res)) {
      return undefined;
    }
    const parsed = runParamsSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: INVALID_RUN_PARAMS });
    }
    const { topic } = parsed.data;
    const step = {
      id: parsed.data.stepId,
      title: parsed.data.title,
      query: parsed.data.query,
    };

    res.writeHead(200, SSE_HEADERS);
    res.flushHeaders?.();

    let seq = 0;
    let closed = false;
    const controller = new AbortController();

    const emit = (event: DeepResearchEmittedEvent) => {
      seq += 1;
      res.write(
        `event: ${DEEP_RESEARCH_STREAM_EVENT}\ndata: ${JSON.stringify({ ...event, seq })}\n\n`,
      );
    };

    const onClose = () => {
      closed = true;
      controller.abort();
    };
    res.on('close', onClose);
    res.on('error', onClose);

    emit({ kind: 'status', status: 'running', code: 'step_started', stepId: step.id });

    try {
      const result = await runner.runStep({ topic, step }, controller.signal, emit);
      if (!closed) {
        emit({
          kind: 'step',
          status: 'running',
          code: 'step_completed',
          stepId: step.id,
          detail: result.detail,
        });
      }
      res.end();
      return undefined;
    } catch (error) {
      if (!closed) {
        if (error instanceof DeepResearchUnsupportedError) {
          emit({
            kind: 'error',
            status: 'failed',
            code: 'provider_unsupported',
            stepId: step.id,
            detail: error.message,
          });
        } else if (!isAbortError(error)) {
          logger.error('[deepResearch] Error running step', error);
          emit({
            kind: 'error',
            status: 'failed',
            code: 'step_failed',
            stepId: step.id,
            detail: 'Error running research step',
          });
        }
      }
      res.end();
      return undefined;
    }
  }

  async function buildReport(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    const parsed = reportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: INVALID_PLAN });
    }

    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      /**
       * The report body's plan id is optional on the wire (clients that build a
       * plan in memory omit it); the runner's contract requires one, so a
       * missing id is minted here and round-trips through `planId`.
       */
      const plan = { ...parsed.data.plan, id: parsed.data.plan.id ?? randomUUID() };
      const report = await runner.buildReport(plan, controller.signal);
      notifyCitationIssues(report);
      if (deps.runStore != null) {
        try {
          const userId = resolveUserId(req);
          if (userId) {
            const completedSteps = plan.steps.map((step) => step.id);
            const stepCursor = {
              activeStepId: null,
              completedStepIds: completedSteps,
              updatedAt: new Date().toISOString(),
            };
            const updateRunStore = deps.runStore.update;
            const updated =
              parsed.data.runId && updateRunStore
                ? await updateRunStore(userId, parsed.data.runId, {
                    status: 'completed',
                    plan: plan as TDeepResearchPlan,
                    report,
                    stepCursor,
                  })
                : null;
            if (!updated) {
              await deps.runStore.save(userId, {
                topic: plan.topic,
                status: 'completed',
                plan: plan as TDeepResearchPlan,
                report,
                stepCursor,
              });
            }
          }
        } catch (saveError) {
          logger.warn('[deepResearch] Failed to persist completed run', saveError);
        }
      }
      return res.status(200).json(report);
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      if (error instanceof DeepResearchUnsupportedError) {
        return res.status(422).json({ error: error.message });
      }
      logger.error('[deepResearch] Error building report', error);
      return res.status(500).json({ error: 'Error building report' });
    }
  }

  async function askReport(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    const parsed = askRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: INVALID_ASK });
    }

    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const answer = await runner.askReport(
        {
          /** The runner reads title, summary and sections only. */
          report: parsed.data.report as unknown as TDeepResearchReport,
          question: parsed.data.question,
        },
        controller.signal,
      );
      return res.status(200).json({ answer });
    } catch (error) {
      if (isAbortError(error)) {
        return res.end();
      }
      if (error instanceof DeepResearchUnsupportedError) {
        return res.status(422).json({ error: error.message });
      }
      logger.error('[deepResearch] Error answering follow-up', error);
      return res.status(500).json({ error: 'Error answering follow-up' });
    }
  }

  async function exportReport(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    const parsed = exportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: INVALID_EXPORT });
    }
    const format = parsed.data.format === 'json' ? 'json' : 'markdown';
    const rawReport = parsed.data.report;
    const report: TDeepResearchReport = {
      planId: rawReport.planId ?? '',
      title: rawReport.title,
      summary: rawReport.summary ?? '',
      sections: rawReport.sections.map((section) => ({
        id: section.id,
        heading: section.heading,
        body: section.body,
        citations: section.citations ?? [],
      })),
      citations: rawReport.citations ?? [],
      generatedAt: rawReport.generatedAt ?? new Date().toISOString(),
    };
    const issues = notifyCitationIssues(report);
    const query = (req.query ?? {}) as Record<string, unknown>;
    const strict =
      parsed.data.strict === true ||
      query.strict === true ||
      query.strict === 'true' ||
      query.strict === '1';
    if (strict && issues.length > 0) {
      res.setHeader('X-Research-Citation-Issues', String(issues.length));
      return res.status(422).json({
        error: 'Report has citation issues and strict export is enabled',
        code: 'CITATION_VALIDATION_FAILED',
        issues,
      });
    }
    const extension = format === 'json' ? 'json' : 'md';
    const contentType =
      format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8';
    const body = format === 'json' ? reportToJson(report) : reportToMarkdown(report);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="research-report.${extension}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Research-Export-Format', format);
    res.setHeader('X-Research-Citation-Issues', String(issues.length));
    return res.status(200).send(body);
  }

  async function saveRun(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const parsed = saveRunSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid run payload' });
    }
    const userId = resolveUserId(req) as string;
    try {
      const data = parsed.data;
      const plan = data.plan
        ? ({ ...data.plan, id: data.plan.id ?? randomUUID() } as TDeepResearchPlan)
        : undefined;
      const report = data.report
        ? ({
            planId: data.report.planId ?? plan?.id ?? '',
            title: data.report.title,
            summary: data.report.summary ?? '',
            sections: data.report.sections.map((section) => ({
              id: section.id,
              heading: section.heading,
              body: section.body,
              citations: section.citations ?? [],
            })),
            citations: data.report.citations ?? [],
            generatedAt: data.report.generatedAt ?? new Date().toISOString(),
          } as TDeepResearchReport)
        : undefined;
      const run = await deps.runStore.save(userId, {
        topic: data.topic,
        ...(data.templateId ? { templateId: data.templateId } : {}),
        ...(data.scope ? { scope: data.scope as TDeepResearchScope } : {}),
        status: data.status ?? (report ? 'completed' : plan ? 'plan_ready' : 'saved'),
        ...(plan ? { plan } : {}),
        ...(report ? { report } : {}),
        ...(data.stepCursor ? { stepCursor: data.stepCursor } : {}),
      });
      return res.status(201).json({ run });
    } catch (error) {
      logger.error('[deepResearch] Error saving run', error);
      return res.status(500).json({ error: 'Error saving run' });
    }
  }

  async function updateRun(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const runId = String((req.params as Record<string, string | undefined>)?.runId ?? '');
    if (!runId) {
      return res.status(400).json({ error: 'runId is required' });
    }
    const updateRunStore = deps.runStore.update;
    if (typeof updateRunStore !== 'function') {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const parsed = updateRunSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid run payload' });
    }
    const data = parsed.data;
    const userId = resolveUserId(req) as string;
    try {
      const patch: Record<string, unknown> = {};
      if (data.topic !== undefined) patch.topic = data.topic;
      if (data.templateId !== undefined) patch.templateId = data.templateId;
      if (data.scope !== undefined) patch.scope = data.scope as TDeepResearchScope;
      if (data.status !== undefined) patch.status = data.status;
      if (data.stepCursor !== undefined) patch.stepCursor = data.stepCursor;
      if (data.plan !== undefined) {
        const plan = { ...data.plan, id: data.plan.id ?? randomUUID() } as TDeepResearchPlan;
        patch.plan = plan;
        patch.stepCursor = {
          activeStepId: data.stepCursor?.activeStepId ?? null,
          completedStepIds:
            data.stepCursor?.completedStepIds ??
            plan.steps
              .filter((step) => (step as { status?: string }).status === 'completed')
              .map((step) => step.id),
          updatedAt: data.stepCursor?.updatedAt ?? new Date().toISOString(),
        };
      }
      if (data.report !== undefined) {
        const plan = patch.plan as TDeepResearchPlan | undefined;
        patch.report = {
          planId: data.report.planId ?? plan?.id ?? '',
          title: data.report.title,
          summary: data.report.summary ?? '',
          sections: data.report.sections.map((section) => ({
            id: section.id,
            heading: section.heading,
            body: section.body,
            citations: section.citations ?? [],
          })),
          citations: data.report.citations ?? [],
          generatedAt: data.report.generatedAt ?? new Date().toISOString(),
        } as TDeepResearchReport;
      }
      const updated = await updateRunStore(
        userId,
        runId,
        patch as Parameters<typeof updateRunStore>[2],
      );
      if (!updated) {
        return res.status(404).json({ error: 'Run not found' });
      }
      return res.status(200).json({ run: updated });
    } catch (error) {
      logger.error('[deepResearch] Error updating run', error);
      return res.status(500).json({ error: 'Error updating run' });
    }
  }

  async function listRuns(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const query = (req.query ?? {}) as Record<string, unknown>;
    const rawLimit = Number(query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 100) : 20;
    try {
      const runs = await deps.runStore.list(resolveUserId(req) as string, limit);
      return res.status(200).json({ runs });
    } catch (error) {
      logger.error('[deepResearch] Error listing runs', error);
      return res.status(500).json({ error: 'Error listing runs' });
    }
  }

  async function getRun(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const runId = String((req.params as Record<string, string> | undefined)?.runId ?? '').trim();
    if (!runId) {
      return res.status(400).json({ error: 'runId is required' });
    }
    try {
      const run = await deps.runStore.get(resolveUserId(req) as string, runId);
      if (!run) {
        return res.status(404).json({ error: 'Run not found' });
      }
      return res.status(200).json({ run });
    } catch (error) {
      logger.error('[deepResearch] Error loading run', error);
      return res.status(500).json({ error: 'Error loading run' });
    }
  }

  async function deleteRun(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const runId = String((req.params as Record<string, string> | undefined)?.runId ?? '').trim();
    if (!runId) {
      return res.status(400).json({ error: 'runId is required' });
    }
    try {
      const deleted = await deps.runStore.remove(resolveUserId(req) as string, runId);
      if (!deleted) {
        return res.status(404).json({ error: 'Run not found' });
      }
      return res.status(200).json({ deleted: true });
    } catch (error) {
      logger.error('[deepResearch] Error deleting run', error);
      return res.status(500).json({ error: 'Error deleting run' });
    }
  }

  async function exportRun(req: ServerRequest, res: Response): Promise<Response> {
    if (!gate(req, res)) {
      return res;
    }
    if (deps.runStore == null) {
      return res.status(503).json({ error: RUN_HISTORY_UNAVAILABLE });
    }
    const runId = String((req.params as Record<string, string> | undefined)?.runId ?? '').trim();
    if (!runId) {
      return res.status(400).json({ error: 'runId is required' });
    }
    try {
      const run = await deps.runStore.get(resolveUserId(req) as string, runId);
      if (!run?.report) {
        return res.status(404).json({ error: 'Run not found' });
      }
      const query = (req.query ?? {}) as Record<string, unknown>;
      const format = String(query.format ?? '').toLowerCase() === 'json' ? 'json' : 'markdown';
      const strict = query.strict === true || query.strict === 'true' || query.strict === '1';
      const issues = notifyCitationIssues(run.report);
      if (strict && issues.length > 0) {
        res.setHeader('X-Research-Citation-Issues', String(issues.length));
        return res.status(422).json({
          error: 'Report has citation issues and strict export is enabled',
          code: 'CITATION_VALIDATION_FAILED',
          issues,
        });
      }
      const extension = format === 'json' ? 'json' : 'md';
      const contentType =
        format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8';
      const body = format === 'json' ? reportToJson(run.report) : reportToMarkdown(run.report);
      res.setHeader('Content-Type', contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="research-run-${runId}.${extension}"`,
      );
      res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Research-Export-Format', format);
      res.setHeader('X-Research-Citation-Issues', String(issues.length));
      return res.status(200).send(body);
    } catch (error) {
      logger.error('[deepResearch] Error exporting run', error);
      return res.status(500).json({ error: 'Error exporting run' });
    }
  }

  return {
    createPlan,
    runStep,
    buildReport,
    askReport,
    exportReport,
    saveRun,
    updateRun,
    listRuns,
    getRun,
    deleteRun,
    exportRun,
  };
}
