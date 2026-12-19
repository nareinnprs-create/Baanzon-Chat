import type { Response } from 'express';
import type { FeedbackDataSource, FeedbackRecord } from './types';
import type { ServerRequest } from '~/types';
import { createFeedbackHandlers } from './handlers';

interface MockResponse {
  res: Response;
  statusCode: number;
  body?: Record<string, unknown>;
}

function mockResponse(): MockResponse {
  let statusCode = 200;
  let body: Record<string, unknown> | undefined;
  const response: MockResponse = {
    statusCode,
    body,
    res: undefined as unknown as Response,
  };
  const res = {
    status(code: number) {
      statusCode = code;
      response.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      body = value;
      response.body = value;
      return res;
    },
  };
  response.res = res as unknown as Response;
  return response;
}

function request(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1', _id: 'user-1', tenantId: 'tenant-a' },
    query: {},
    params: {},
    body: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function dataSource(): jest.Mocked<FeedbackDataSource> {
  return {
    createFeedback: jest.fn(),
    getFeedback: jest.fn(),
    listFeedback: jest.fn(),
    updateFeedback: jest.fn(),
    deleteFeedback: jest.fn(),
    deleteMessages: jest.fn(),
  } as unknown as jest.Mocked<FeedbackDataSource>;
}

const FEEDBACK_ID = '507f1f77bcf86cd799439011';
const SUBMITTED_AT = new Date('2024-01-01T00:00:00.000Z');

function record(overrides: Partial<FeedbackRecord> = {}): FeedbackRecord {
  return {
    _id: FEEDBACK_ID,
    userId: 'user-1',
    type: 'bug',
    subject: 'Bug',
    message: 'Something broke',
    submittedAt: SUBMITTED_AT,
    status: 'open',
    ...overrides,
  };
}

describe('createFeedbackHandlers', () => {
  it('returns 401 for every route without an authenticated user', async () => {
    const local = createFeedbackHandlers(dataSource());
    const unauthenticated = request({ user: undefined });

    const list = mockResponse();
    await local.list(unauthenticated, list.res);
    expect(list.statusCode).toBe(401);

    const get = mockResponse();
    await local.get(unauthenticated, get.res);
    expect(get.statusCode).toBe(401);

    const create = mockResponse();
    await local.create(unauthenticated, create.res);
    expect(create.statusCode).toBe(401);

    const update = mockResponse();
    await local.update(unauthenticated, update.res);
    expect(update.statusCode).toBe(401);

    const remove = mockResponse();
    await local.delete(unauthenticated, remove.res);
    expect(remove.statusCode).toBe(401);

    const adminList = mockResponse();
    await local.adminList(unauthenticated, adminList.res);
    expect(adminList.statusCode).toBe(401);

    const adminUpdate = mockResponse();
    await local.adminUpdate(unauthenticated, adminUpdate.res);
    expect(adminUpdate.statusCode).toBe(401);

    const adminModerate = mockResponse();
    await local.adminModerate(unauthenticated, adminModerate.res);
    expect(adminModerate.statusCode).toBe(401);
  });

  it('lists only the authenticated user feedback with filters applied', async () => {
    const listFeedback = jest.fn().mockResolvedValue([record()]);
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.list(request({ query: { type: 'bug', status: 'open' } }), response.res);

    expect(listFeedback).toHaveBeenCalledWith({ userId: 'user-1', type: 'bug', status: 'open' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      feedback: [
        {
          id: FEEDBACK_ID,
          userId: 'user-1',
          type: 'bug',
          subject: 'Bug',
          message: 'Something broke',
          submittedAt: SUBMITTED_AT.toISOString(),
          status: 'open',
        },
      ],
    });
  });

  it('rejects an invalid type filter', async () => {
    const listFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.list(request({ query: { type: 'rant' } }), response.res);

    expect(response.statusCode).toBe(400);
    expect(listFeedback).not.toHaveBeenCalled();
  });

  it('returns 404 for feedback owned by another user', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record({ userId: 'user-2' }));
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback });
    const response = mockResponse();

    await local.get(request({ params: { id: FEEDBACK_ID } }), response.res);

    expect(response.statusCode).toBe(404);
  });

  it('hides feedback belonging to another tenant', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record({ tenantId: 'tenant-b' }));
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback });
    const response = mockResponse();

    await local.get(request({ params: { id: FEEDBACK_ID } }), response.res);

    expect(response.statusCode).toBe(404);
  });

  it('returns feedback to its owner', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record());
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback });
    const response = mockResponse();

    await local.get(request({ params: { id: FEEDBACK_ID } }), response.res);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      id: FEEDBACK_ID,
      userId: 'user-1',
      type: 'bug',
      subject: 'Bug',
      message: 'Something broke',
      submittedAt: SUBMITTED_AT.toISOString(),
      status: 'open',
    });
  });

  it('rejects a malformed feedback id', async () => {
    const getFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback });
    const response = mockResponse();

    await local.get(request({ params: { id: 'not-an-id' } }), response.res);

    expect(response.statusCode).toBe(400);
    expect(getFeedback).not.toHaveBeenCalled();
  });

  it('always attributes new feedback to the authenticated user', async () => {
    const createFeedback = jest.fn().mockResolvedValue(record());
    const local = createFeedbackHandlers({ ...dataSource(), createFeedback });
    const response = mockResponse();

    await local.create(
      request({
        body: { userId: 'attacker', type: 'bug', subject: 'Bug', message: 'Something broke' },
      }),
      response.res,
    );

    expect(createFeedback).toHaveBeenCalledWith({
      userId: 'user-1',
      type: 'bug',
      subject: 'Bug',
      message: 'Something broke',
    });
    expect(response.statusCode).toBe(201);
  });

  it('rejects an invalid feedback payload without writing', async () => {
    const createFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), createFeedback });
    const response = mockResponse();

    await local.create(
      request({ body: { type: 'rant', subject: 'Bug', message: 'x' } }),
      response.res,
    );

    expect(response.statusCode).toBe(400);
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it('creates a content report and serializes its target fields', async () => {
    const contentReport = record({
      type: 'content_report',
      subject: 'Reported message: offensive',
      message: 'Hateful reply',
      targetType: 'message',
      targetId: 'assistant-1',
      conversationId: 'convo-1',
      reason: 'offensive',
      contentSnapshot: 'Hateful reply',
    });
    const createFeedback = jest.fn().mockResolvedValue(contentReport);
    const local = createFeedbackHandlers({ ...dataSource(), createFeedback });
    const response = mockResponse();

    await local.create(
      request({
        body: {
          type: 'content_report',
          subject: 'Reported message: offensive',
          message: 'Hateful reply',
          targetType: 'message',
          targetId: 'assistant-1',
          conversationId: 'convo-1',
          reason: 'offensive',
          contentSnapshot: 'Hateful reply',
        },
      }),
      response.res,
    );

    expect(createFeedback).toHaveBeenCalledWith({
      userId: 'user-1',
      type: 'content_report',
      subject: 'Reported message: offensive',
      message: 'Hateful reply',
      targetType: 'message',
      targetId: 'assistant-1',
      conversationId: 'convo-1',
      reason: 'offensive',
      contentSnapshot: 'Hateful reply',
    });
    expect(response.statusCode).toBe(201);
    expect(response.body).toEqual({
      id: FEEDBACK_ID,
      userId: 'user-1',
      type: 'content_report',
      subject: 'Reported message: offensive',
      message: 'Hateful reply',
      submittedAt: SUBMITTED_AT.toISOString(),
      status: 'open',
      targetType: 'message',
      targetId: 'assistant-1',
      conversationId: 'convo-1',
      reason: 'offensive',
      contentSnapshot: 'Hateful reply',
    });
  });

  it('requires a reason for content reports', async () => {
    const createFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), createFeedback });
    const response = mockResponse();

    await local.create(
      request({
        body: {
          type: 'content_report',
          subject: 'Reported message',
          message: 'Something wrong',
          targetType: 'message',
          targetId: 'assistant-1',
        },
      }),
      response.res,
    );

    expect(response.statusCode).toBe(400);
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it('accepts the content_report type filter on list and adminList', async () => {
    const contentReport = record({
      type: 'content_report',
      subject: 'Reported agent: spam',
      message: 'spam',
      targetType: 'agent',
      targetId: 'agent-1',
      reason: 'spam',
      contentSnapshot: 'Agent description',
    });
    const listFeedback = jest.fn().mockResolvedValue([contentReport]);
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const list = mockResponse();
    await local.list(request({ query: { type: 'content_report' } }), list.res);
    expect(listFeedback).toHaveBeenCalledWith({ userId: 'user-1', type: 'content_report' });
    expect(list.statusCode).toBe(200);

    const admin = mockResponse();
    await local.adminList(request({ query: { type: 'content_report' } }), admin.res);
    expect(admin.statusCode).toBe(200);
    expect(admin.body).toEqual({
      feedback: [
        {
          id: FEEDBACK_ID,
          userId: 'user-1',
          type: 'content_report',
          subject: 'Reported agent: spam',
          message: 'spam',
          submittedAt: SUBMITTED_AT.toISOString(),
          status: 'open',
          targetType: 'agent',
          targetId: 'agent-1',
          reason: 'spam',
          contentSnapshot: 'Agent description',
        },
      ],
    });
  });

  it('updates owned feedback with the validated patch only', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record());
    const updateFeedback = jest.fn().mockResolvedValue(record({ status: 'resolved' }));
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback, updateFeedback });
    const response = mockResponse();

    await local.update(
      request({ params: { id: FEEDBACK_ID }, body: { status: 'resolved', userId: 'attacker' } }),
      response.res,
    );

    expect(updateFeedback).toHaveBeenCalledWith(FEEDBACK_ID, { status: 'resolved' });
    expect(response.statusCode).toBe(200);
  });

  it('rejects an empty update patch', async () => {
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.update(request({ params: { id: FEEDBACK_ID }, body: {} }), response.res);

    expect(response.statusCode).toBe(400);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('rejects a processedBy that is not an object id', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record());
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback, updateFeedback });
    const response = mockResponse();

    await local.update(
      request({ params: { id: FEEDBACK_ID }, body: { processedBy: 'not-an-id' } }),
      response.res,
    );

    expect(response.statusCode).toBe(400);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('refuses to update feedback owned by another user', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record({ userId: 'user-2' }));
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback, updateFeedback });
    const response = mockResponse();

    await local.update(
      request({ params: { id: FEEDBACK_ID }, body: { status: 'resolved' } }),
      response.res,
    );

    expect(response.statusCode).toBe(404);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('deletes owned feedback', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record());
    const deleteFeedback = jest.fn().mockResolvedValue(true);
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback, deleteFeedback });
    const response = mockResponse();

    await local.delete(request({ params: { id: FEEDBACK_ID } }), response.res);

    expect(deleteFeedback).toHaveBeenCalledWith(FEEDBACK_ID);
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ deleted: true });
  });

  it('refuses to delete feedback owned by another user', async () => {
    const getFeedback = jest.fn().mockResolvedValue(record({ userId: 'user-2' }));
    const deleteFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), getFeedback, deleteFeedback });
    const response = mockResponse();

    await local.delete(request({ params: { id: FEEDBACK_ID } }), response.res);

    expect(response.statusCode).toBe(404);
    expect(deleteFeedback).not.toHaveBeenCalled();
  });

  it('surfaces a storage failure as a 500', async () => {
    const listFeedback = jest.fn().mockRejectedValue(new Error('boom'));
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.list(request(), response.res);

    expect(response.statusCode).toBe(500);
  });

  it('adminList returns every report with no owner filter', async () => {
    const listFeedback = jest
      .fn()
      .mockResolvedValue([record({ userId: 'user-2', status: 'in_progress' })]);
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.adminList(request(), response.res);

    expect(listFeedback).toHaveBeenCalledWith({});
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      feedback: [
        {
          id: FEEDBACK_ID,
          userId: 'user-2',
          type: 'bug',
          subject: 'Bug',
          message: 'Something broke',
          submittedAt: SUBMITTED_AT.toISOString(),
          status: 'in_progress',
        },
      ],
    });
  });

  it('adminList applies type and status filters', async () => {
    const listFeedback = jest.fn().mockResolvedValue([]);
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.adminList(request({ query: { type: 'feature', status: 'open' } }), response.res);

    expect(listFeedback).toHaveBeenCalledWith({ type: 'feature', status: 'open' });
    expect(response.statusCode).toBe(200);
  });

  it('adminList rejects an invalid status filter', async () => {
    const listFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), listFeedback });
    const response = mockResponse();

    await local.adminList(request({ query: { status: 'lost' } }), response.res);

    expect(response.statusCode).toBe(400);
    expect(listFeedback).not.toHaveBeenCalled();
  });

  it('adminUpdate triages any report and records the acting admin', async () => {
    const adminId = '507f1f77bcf86cd799439012';
    const updateFeedback = jest
      .fn()
      .mockResolvedValue(record({ status: 'resolved', processedBy: adminId }));
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(
      request({
        user: { id: adminId, _id: adminId, tenantId: 'tenant-a' },
        params: { id: FEEDBACK_ID },
        body: { status: 'resolved' },
      }),
      response.res,
    );

    expect(updateFeedback).toHaveBeenCalledWith(FEEDBACK_ID, {
      status: 'resolved',
      processedBy: adminId,
    });
    expect(response.statusCode).toBe(200);
  });

  it('adminUpdate rejects an empty patch', async () => {
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(request({ params: { id: FEEDBACK_ID }, body: {} }), response.res);

    expect(response.statusCode).toBe(400);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('adminUpdate rejects a processedBy that is not an object id', async () => {
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(
      request({ params: { id: FEEDBACK_ID }, body: { status: 'closed', processedBy: 'nope' } }),
      response.res,
    );

    expect(response.statusCode).toBe(400);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('adminUpdate returns 404 for an unknown id', async () => {
    const adminId = '507f1f77bcf86cd799439012';
    const updateFeedback = jest.fn().mockResolvedValue(null);
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(
      request({
        user: { id: adminId, _id: adminId, tenantId: 'tenant-a' },
        params: { id: FEEDBACK_ID },
        body: { status: 'closed' },
      }),
      response.res,
    );

    expect(response.statusCode).toBe(404);
  });

  it('adminUpdate rejects a malformed id', async () => {
    const updateFeedback = jest.fn();
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(
      request({ params: { id: 'not-an-id' }, body: { status: 'closed' } }),
      response.res,
    );

    expect(response.statusCode).toBe(400);
    expect(updateFeedback).not.toHaveBeenCalled();
  });

  it('adminUpdate returns content report target fields after triage', async () => {
    const adminId = '507f1f77bcf86cd799439012';
    const updateFeedback = jest.fn().mockResolvedValue(
      record({
        type: 'content_report',
        status: 'resolved',
        processedBy: adminId,
        targetType: 'message',
        targetId: 'assistant-1',
        conversationId: 'convo-1',
        reason: 'violent',
        contentSnapshot: 'Snapshot text',
      }),
    );
    const local = createFeedbackHandlers({ ...dataSource(), updateFeedback });
    const response = mockResponse();

    await local.adminUpdate(
      request({
        user: { id: adminId, _id: adminId, tenantId: 'tenant-a' },
        params: { id: FEEDBACK_ID },
        body: { status: 'resolved' },
      }),
      response.res,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      type: 'content_report',
      status: 'resolved',
      processedBy: adminId,
      targetType: 'message',
      targetId: 'assistant-1',
      conversationId: 'convo-1',
      reason: 'violent',
      contentSnapshot: 'Snapshot text',
    });
  });

  describe('adminModerate', () => {
    const adminId = '507f1f77bcf86cd799439012';
    const contentReport = (overrides: Partial<FeedbackRecord> = {}) =>
      record({
        userId: 'user-2',
        type: 'content_report',
        subject: 'Reported message: offensive',
        message: 'Hateful reply',
        targetType: 'message',
        targetId: 'assistant-1',
        conversationId: 'convo-1',
        reason: 'offensive',
        contentSnapshot: 'Hateful reply',
        ...overrides,
      });
    const adminRequest = (body: Record<string, unknown>, id = FEEDBACK_ID) =>
      request({
        user: { id: adminId, _id: adminId, tenantId: 'tenant-a' },
        params: { id },
        body,
      });

    it('removes the reported message and records moderation fields', async () => {
      const getFeedback = jest.fn().mockResolvedValue(contentReport());
      const deleteMessages = jest.fn().mockResolvedValue({ acknowledged: true, deletedCount: 1 });
      const updateFeedback = jest.fn().mockResolvedValue(
        contentReport({
          status: 'resolved',
          processedBy: adminId,
          moderationAction: 'remove_content',
          moderatedBy: adminId,
          moderatedAt: new Date('2024-03-01T00:00:00.000Z'),
          moderationNote: 'Removed',
        }),
      );
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(
        adminRequest({ action: 'remove_content', note: 'Removed' }),
        response.res,
      );

      expect(deleteMessages).toHaveBeenCalledWith({
        messageId: 'assistant-1',
        conversationId: 'convo-1',
        user: 'user-2',
      });
      expect(updateFeedback).toHaveBeenCalledWith(
        FEEDBACK_ID,
        expect.objectContaining({
          status: 'resolved',
          moderationAction: 'remove_content',
          moderatedBy: adminId,
          moderatedAt: expect.any(Date),
          moderationNote: 'Removed',
        }),
      );
      expect(response.statusCode).toBe(200);
      expect(response.body).toMatchObject({
        id: FEEDBACK_ID,
        status: 'resolved',
        moderationAction: 'remove_content',
        moderatedBy: adminId,
        moderatedAt: '2024-03-01T00:00:00.000Z',
        moderationNote: 'Removed',
      });
    });

    it('returns 404 when the reported message no longer exists', async () => {
      const getFeedback = jest.fn().mockResolvedValue(contentReport());
      const deleteMessages = jest.fn().mockResolvedValue({ acknowledged: true, deletedCount: 0 });
      const updateFeedback = jest.fn();
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(response.statusCode).toBe(404);
      expect(updateFeedback).not.toHaveBeenCalled();
    });

    it('returns 404 when the report does not exist', async () => {
      const getFeedback = jest.fn().mockResolvedValue(null);
      const deleteMessages = jest.fn();
      const updateFeedback = jest.fn();
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(response.statusCode).toBe(404);
      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).not.toHaveBeenCalled();
    });

    it('dismisses a report without deleting content', async () => {
      const getFeedback = jest.fn().mockResolvedValue(contentReport());
      const deleteMessages = jest.fn();
      const updateFeedback = jest.fn().mockResolvedValue(
        contentReport({
          status: 'closed',
          moderationAction: 'dismiss',
          moderatedBy: adminId,
        }),
      );
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'dismiss' }), response.res);

      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).toHaveBeenCalledWith(
        FEEDBACK_ID,
        expect.objectContaining({
          status: 'closed',
          moderationAction: 'dismiss',
          moderatedBy: adminId,
        }),
      );
      expect(response.statusCode).toBe(200);
      expect(response.body).toMatchObject({ status: 'closed', moderationAction: 'dismiss' });
    });

    it('resolves a report', async () => {
      const getFeedback = jest.fn().mockResolvedValue(contentReport());
      const deleteMessages = jest.fn();
      const updateFeedback = jest
        .fn()
        .mockResolvedValue(contentReport({ status: 'resolved', moderationAction: 'resolve' }));
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'resolve' }), response.res);

      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).toHaveBeenCalledWith(
        FEEDBACK_ID,
        expect.objectContaining({ status: 'resolved', moderationAction: 'resolve' }),
      );
      expect(response.statusCode).toBe(200);
    });

    it('treats remove_content on an agent report as dismiss and never deletes', async () => {
      const getFeedback = jest.fn().mockResolvedValue(
        contentReport({
          targetType: 'agent',
          targetId: 'agent-1',
          conversationId: undefined,
        }),
      );
      const deleteMessages = jest.fn();
      const updateFeedback = jest.fn().mockResolvedValue(
        contentReport({
          targetType: 'agent',
          status: 'closed',
          moderationAction: 'dismiss',
        }),
      );
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).toHaveBeenCalledWith(
        FEEDBACK_ID,
        expect.objectContaining({
          status: 'closed',
          moderationAction: 'dismiss',
        }),
      );
      expect(response.statusCode).toBe(200);
    });

    it('rejects remove_content for a message report missing target ids', async () => {
      const getFeedback = jest
        .fn()
        .mockResolvedValue(contentReport({ targetId: undefined, conversationId: undefined }));
      const deleteMessages = jest.fn();
      const updateFeedback = jest.fn();
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(response.statusCode).toBe(400);
      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).not.toHaveBeenCalled();
    });

    it('rejects remove_content for a non-content report', async () => {
      const getFeedback = jest.fn().mockResolvedValue(record());
      const deleteMessages = jest.fn();
      const updateFeedback = jest.fn();
      const local = createFeedbackHandlers({
        ...dataSource(),
        getFeedback,
        deleteMessages,
        updateFeedback,
      });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(response.statusCode).toBe(400);
      expect(deleteMessages).not.toHaveBeenCalled();
      expect(updateFeedback).not.toHaveBeenCalled();
    });

    it('rejects an invalid moderation action', async () => {
      const getFeedback = jest.fn();
      const updateFeedback = jest.fn();
      const local = createFeedbackHandlers({ ...dataSource(), getFeedback, updateFeedback });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'delete_everything' }), response.res);

      expect(response.statusCode).toBe(400);
      expect(getFeedback).not.toHaveBeenCalled();
      expect(updateFeedback).not.toHaveBeenCalled();
    });

    it('rejects a malformed feedback id', async () => {
      const getFeedback = jest.fn();
      const local = createFeedbackHandlers({ ...dataSource(), getFeedback });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'dismiss' }, 'not-an-id'), response.res);

      expect(response.statusCode).toBe(400);
      expect(getFeedback).not.toHaveBeenCalled();
    });

    it('surfaces a storage failure as a 500', async () => {
      const getFeedback = jest.fn().mockResolvedValue(contentReport());
      const deleteMessages = jest.fn().mockRejectedValue(new Error('boom'));
      const local = createFeedbackHandlers({ ...dataSource(), getFeedback, deleteMessages });
      const response = mockResponse();

      await local.adminModerate(adminRequest({ action: 'remove_content' }), response.res);

      expect(response.statusCode).toBe(500);
    });
  });
});
