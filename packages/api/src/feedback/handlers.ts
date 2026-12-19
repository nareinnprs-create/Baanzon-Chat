import { z } from 'zod';
import { isValidObjectIdString, logger } from '@librechat/data-schemas';
import type { CreateFeedbackInput, UpdateFeedbackInput } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { FeedbackDataSource, FeedbackDTO, FeedbackHandlers, FeedbackRecord } from './types';
import type { ServerRequest } from '~/types';
import { resolveRequestTenantId } from '~/middleware/tenant';
import { queryString } from '~/utils/query';

const TYPES = ['bug', 'feature', 'improvement', 'general', 'content_report'] as const;
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
const TARGET_TYPES = ['message', 'agent', 'recap', 'image', 'research', 'other'] as const;
const MODERATION_ACTIONS = ['remove_content', 'dismiss', 'resolve'] as const;

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value);
}

const createFeedbackSchema = z
  .object({
    email: z.string().trim().email().max(200).optional(),
    type: z.enum(TYPES),
    subject: z.string().trim().min(1).max(300),
    message: z.string().trim().min(1).max(4000),
    rating: z.number().int().min(0).max(5).optional(),
    submittedAt: z.coerce.date().optional(),
    targetType: z.enum(TARGET_TYPES).optional(),
    targetId: z.string().trim().max(200).optional(),
    conversationId: z.string().trim().max(200).optional(),
    reason: z.string().trim().min(1).max(200).optional(),
    contentSnapshot: z.string().max(8000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'content_report' && !data.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Reason is required for content reports',
      });
    }
  });

const updateFeedbackSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  processedBy: z.string().trim().min(1).optional(),
});

const moderateFeedbackSchema = z.object({
  action: z.enum(MODERATION_ACTIONS),
  note: z.string().trim().max(2000).optional(),
});

interface Actor {
  userId: string;
  tenantId?: string;
}

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Invalid feedback payload';
  }
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

function toIso(value?: Date | string): string | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function serializeFeedback(record: FeedbackRecord): FeedbackDTO {
  return {
    id: record._id == null ? '' : String(record._id),
    userId: record.userId == null ? undefined : String(record.userId),
    email: record.email,
    type: record.type,
    subject: record.subject,
    message: record.message,
    rating: record.rating,
    submittedAt: toIso(record.submittedAt),
    status: record.status ?? 'open',
    processedBy: record.processedBy == null ? undefined : String(record.processedBy),
    targetType: record.targetType,
    targetId: record.targetId,
    conversationId: record.conversationId,
    reason: record.reason,
    contentSnapshot: record.contentSnapshot,
    moderationAction: record.moderationAction,
    moderatedBy: record.moderatedBy == null ? undefined : String(record.moderatedBy),
    moderatedAt: toIso(record.moderatedAt),
    moderationNote: record.moderationNote,
    tenantId: record.tenantId,
    createdAt: toIso(record.createdAt),
    updatedAt: toIso(record.updatedAt),
  };
}

/** A record is visible only to its owner and only within the requester's tenant. */
function isVisible(record: FeedbackRecord, actor: Actor): boolean {
  const owner = record.userId == null ? '' : String(record.userId);
  if (owner !== actor.userId) {
    return false;
  }
  if (record.tenantId != null && actor.tenantId != null && record.tenantId !== actor.tenantId) {
    return false;
  }
  return true;
}

export function createFeedbackHandlers(deps: FeedbackDataSource): FeedbackHandlers {
  function resolveActor(req: ServerRequest, res: Response): Actor | null {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return { userId, tenantId: resolveRequestTenantId(req) };
  }

  function resolveId(req: ServerRequest, res: Response): string | null {
    const { id } = req.params as { id?: string };
    if (!id || !isValidObjectIdString(id)) {
      res.status(400).json({ error: 'Invalid feedback id' });
      return null;
    }
    return id;
  }

  /** Shared type/status filter parsing for the owner and admin lists. */
  function parseListFilters(
    req: ServerRequest,
    res: Response,
  ): { type?: (typeof TYPES)[number]; status?: (typeof STATUSES)[number] } | null {
    const filters: { type?: (typeof TYPES)[number]; status?: (typeof STATUSES)[number] } = {};
    const rawType = queryString(req.query.type);
    if (rawType != null) {
      if (!isOneOf(TYPES, rawType)) {
        res.status(400).json({ error: 'type is invalid' });
        return null;
      }
      filters.type = rawType;
    }
    const rawStatus = queryString(req.query.status);
    if (rawStatus != null) {
      if (!isOneOf(STATUSES, rawStatus)) {
        res.status(400).json({ error: 'status is invalid' });
        return null;
      }
      filters.status = rawStatus;
    }
    return filters;
  }

  async function list(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const filters = parseListFilters(req, res);
    if (!filters) {
      return res;
    }
    try {
      const feedback = await deps.listFeedback({ userId: actor.userId, ...filters });
      return res.status(200).json({ feedback: feedback.map(serializeFeedback) });
    } catch (error) {
      logger.error('[feedback] Error listing feedback', error);
      return res.status(500).json({ error: 'Error listing feedback' });
    }
  }

  async function get(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const id = resolveId(req, res);
    if (!id) {
      return res;
    }
    try {
      const feedback = await deps.getFeedback(id);
      if (!feedback || !isVisible(feedback, actor)) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      return res.status(200).json(serializeFeedback(feedback));
    } catch (error) {
      logger.error('[feedback] Error fetching feedback', error);
      return res.status(500).json({ error: 'Error fetching feedback' });
    }
  }

  async function create(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const parsed = createFeedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: describeIssue(parsed.error) });
    }
    try {
      const input: CreateFeedbackInput = { ...parsed.data, userId: actor.userId };
      const created = await deps.createFeedback(input);
      return res.status(201).json(serializeFeedback(created));
    } catch (error) {
      logger.error('[feedback] Error creating feedback', error);
      return res.status(500).json({ error: 'Error creating feedback' });
    }
  }

  async function update(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const id = resolveId(req, res);
    if (!id) {
      return res;
    }
    const parsed = updateFeedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: describeIssue(parsed.error) });
    }
    const patch: UpdateFeedbackInput = parsed.data;
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'At least one field must be provided for update' });
    }
    if (patch.processedBy != null && !isValidObjectIdString(patch.processedBy)) {
      return res.status(400).json({ error: 'processedBy must be a valid id' });
    }
    try {
      const existing = await deps.getFeedback(id);
      if (!existing || !isVisible(existing, actor)) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      const updated = await deps.updateFeedback(id, patch);
      if (!updated) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      return res.status(200).json(serializeFeedback(updated));
    } catch (error) {
      logger.error('[feedback] Error updating feedback', error);
      return res.status(500).json({ error: 'Error updating feedback' });
    }
  }

  async function remove(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const id = resolveId(req, res);
    if (!id) {
      return res;
    }
    try {
      const existing = await deps.getFeedback(id);
      if (!existing || !isVisible(existing, actor)) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      const deleted = await deps.deleteFeedback(id);
      if (!deleted) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      return res.status(200).json({ deleted: true });
    } catch (error) {
      logger.error('[feedback] Error deleting feedback', error);
      return res.status(500).json({ error: 'Error deleting feedback' });
    }
  }

  /** Admin: every report across users; the tenant plugin still scopes by tenant. */
  async function adminList(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const filters = parseListFilters(req, res);
    if (!filters) {
      return res;
    }
    try {
      const feedback = await deps.listFeedback(filters);
      return res.status(200).json({ feedback: feedback.map(serializeFeedback) });
    } catch (error) {
      logger.error('[feedback] Error listing feedback', error);
      return res.status(500).json({ error: 'Error listing feedback' });
    }
  }

  /** Admin: triage any report; changing status records the acting admin. */
  async function adminUpdate(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const id = resolveId(req, res);
    if (!id) {
      return res;
    }
    const parsed = updateFeedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: describeIssue(parsed.error) });
    }
    const patch: UpdateFeedbackInput = {
      ...parsed.data,
      // Attribute the triage action to the acting admin unless they set someone else.
      processedBy: parsed.data.processedBy ?? actor.userId,
    };
    if (Object.keys(parsed.data).length === 0) {
      return res.status(400).json({ error: 'At least one field must be provided for update' });
    }
    if (patch.processedBy != null && !isValidObjectIdString(patch.processedBy)) {
      return res.status(400).json({ error: 'processedBy must be a valid id' });
    }
    try {
      const updated = await deps.updateFeedback(id, patch);
      if (!updated) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      return res.status(200).json(serializeFeedback(updated));
    } catch (error) {
      logger.error('[feedback] Error updating feedback', error);
      return res.status(500).json({ error: 'Error updating feedback' });
    }
  }

  /** Admin: removes reported message content or dismisses/resolves a report. */
  async function adminModerate(req: ServerRequest, res: Response): Promise<Response> {
    const actor = resolveActor(req, res);
    if (!actor) {
      return res;
    }
    const id = resolveId(req, res);
    if (!id) {
      return res;
    }
    const parsed = moderateFeedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: describeIssue(parsed.error) });
    }
    const { action, note } = parsed.data;
    try {
      const existing = await deps.getFeedback(id);
      if (!existing) {
        return res.status(404).json({ error: 'Feedback not found' });
      }

      const now = new Date();
      const basePatch: UpdateFeedbackInput = {
        moderatedBy: actor.userId,
        moderatedAt: now,
        processedBy: actor.userId,
        ...(note !== undefined ? { moderationNote: note } : {}),
      };
      let patch: UpdateFeedbackInput;

      if (action === 'remove_content') {
        if (existing.type !== 'content_report') {
          return res.status(400).json({
            error: 'Content removal is only supported for content reports',
          });
        }
        if (existing.targetType !== 'message') {
          // Agents and other targets cannot be deleted from here; dismiss the report instead.
          patch = {
            ...basePatch,
            status: 'closed',
            moderationAction: 'dismiss',
            moderationNote:
              note ?? 'Content removal is not supported for this target type; report dismissed.',
          };
        } else {
          if (!existing.targetId || !existing.conversationId) {
            return res.status(400).json({
              error: 'Report is missing the target message or conversation id',
            });
          }
          const ownerId = existing.userId == null ? undefined : String(existing.userId);
          const result = await deps.deleteMessages({
            messageId: existing.targetId,
            conversationId: existing.conversationId,
            ...(ownerId ? { user: ownerId } : {}),
          });
          if ((result?.deletedCount ?? 0) === 0) {
            return res.status(404).json({ error: 'Reported message not found' });
          }
          patch = {
            ...basePatch,
            status: 'resolved',
            moderationAction: 'remove_content',
          };
        }
      } else if (action === 'dismiss') {
        patch = { ...basePatch, status: 'closed', moderationAction: 'dismiss' };
      } else {
        patch = { ...basePatch, status: 'resolved', moderationAction: 'resolve' };
      }

      const updated = await deps.updateFeedback(id, patch);
      if (!updated) {
        return res.status(404).json({ error: 'Feedback not found' });
      }
      return res.status(200).json(serializeFeedback(updated));
    } catch (error) {
      logger.error('[feedback] Error moderating feedback', error);
      return res.status(500).json({ error: 'Error moderating feedback' });
    }
  }

  return { list, get, create, update, delete: remove, adminList, adminUpdate, adminModerate };
}
