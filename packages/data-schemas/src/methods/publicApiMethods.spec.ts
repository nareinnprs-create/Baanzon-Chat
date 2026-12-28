import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createImageEditMethods } from './imageEdit';
import { createWebhookMethods } from './webhook';
import { createBatchMethods } from './batch';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('image edit methods', () => {
  const methods = createImageEditMethods(mongoose);
  const user = new mongoose.Types.ObjectId().toString();

  it('creates, lists and bounds edit history', async () => {
    const created = await methods.createImageEdit({
      user,
      operation: 'inpaint',
      prompt: 'remove cup',
      revisedPrompt: 'remove the cup',
      seed: 42,
      model: 'img-edit',
      provider: 'openai',
      sourceFileId: 'file-1',
      conversationId: 'convo-1',
      images: [{ url: '/img/1.png', mime: 'image/png', bytes: 123, width: 512, height: 512 }],
    });
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBeTruthy();

    await methods.createImageEdit({
      user,
      operation: 'variation',
      prompt: '',
      seed: null,
      images: [{ url: '/img/2.png', mime: 'image/png' }],
    });
    await methods.createImageEdit({
      user: 'other-user',
      operation: 'upscale',
      prompt: 'x',
      images: [{ url: '/img/3.png', mime: 'image/png' }],
    });

    const list = await methods.listImageEdits(user, 10);
    expect(list).toHaveLength(2);
    expect(list[0].images[0].url).toBeTruthy();
    expect(await methods.listImageEdits(user, 0)).toHaveLength(1);
    expect(await methods.listImageEdits(user, 500)).toHaveLength(2);
    expect(await methods.listImageEdits('nobody')).toEqual([]);
  });
});

describe('webhook methods', () => {
  const methods = createWebhookMethods(mongoose);
  const user = new mongoose.Types.ObjectId().toString();

  it('manages webhook CRUD and deliveries', async () => {
    const hook = await methods.createWebhook({
      userId: user,
      tenantId: 'tenant-1',
      name: 'Hook',
      url: 'https://example.test/hook',
      events: ['chat.completion.completed'],
    });
    expect(hook.secret).toMatch(/^whsec_/);
    const id = String((hook as { _id?: unknown })._id);

    expect(await methods.listWebhooks({ userId: user, tenantId: 'tenant-1' })).toHaveLength(1);
    expect(await methods.listWebhooks({ userId: user, active: false })).toHaveLength(0);
    expect(await methods.getWebhook(id, user)).toBeTruthy();
    expect(await methods.getWebhook('not-an-id', user)).toBeNull();

    const updated = await methods.updateWebhook(id, user, { active: false, name: 'Renamed' });
    expect(updated?.active).toBe(false);
    expect(await methods.updateWebhook(id, user, {})).toBeTruthy();
    expect(await methods.updateWebhook('not-an-id', user, { active: true })).toBeNull();

    const delivery = await methods.createWebhookDelivery({
      webhookId: id,
      userId: user,
      event: 'chat.completion.completed',
      eventId: 'evt-1',
      requestBody: { ok: true },
    });
    const deliveryId = String((delivery as { _id?: unknown })._id);
    expect(await methods.listWebhookDeliveries(id, user)).toHaveLength(1);
    expect(await methods.listWebhookDeliveries('not-an-id', user)).toEqual([]);
    const done = await methods.updateWebhookDelivery(deliveryId, {
      status: 'delivered',
      attempts: 1,
      responseStatus: 200,
    });
    expect(done?.status).toBe('delivered');
    expect(await methods.updateWebhookDelivery('not-an-id', { status: 'failed' })).toBeNull();

    const firstDeduped = await methods.createWebhookDelivery({
      webhookId: id,
      userId: user,
      event: 'chat.completion.completed',
      eventId: 'evt-2',
      idempotencyKey: 'idem-2',
    });
    const secondDeduped = await methods.createWebhookDelivery({
      webhookId: id,
      userId: user,
      event: 'chat.completion.completed',
      eventId: 'evt-2',
      idempotencyKey: 'idem-2',
    });
    expect(String(secondDeduped._id)).toBe(String(firstDeduped._id));
    expect(await methods.listWebhookDeliveries(id, user)).toHaveLength(2);

    expect(await methods.deleteWebhook(id, user)).toBe(true);
    expect(await methods.deleteWebhook(id, user)).toBe(false);
    expect(await methods.deleteWebhook('not-an-id', user)).toBe(false);
    expect(await methods.listWebhookDeliveries(id, user)).toEqual([]);
  });
});

describe('batch methods', () => {
  const methods = createBatchMethods(mongoose);
  const user = new mongoose.Types.ObjectId().toString();

  it('creates, updates, starts, cancels and lists batches', async () => {
    const batch = await methods.createBatch({
      userId: user,
      tenantId: 'tenant-1',
      requests: [
        { custom_id: 'a', body: { model: 'm', messages: [] } },
        { custom_id: 'b', method: 'POST', url: '/v1/chat/completions', body: {} },
      ],
      metadata: { source: 'test' },
    });
    const id = String((batch as { _id?: unknown })._id);
    expect(batch.requestCounts?.total).toBe(2);

    expect(await methods.getBatch(id, user)).toBeTruthy();
    expect(await methods.getBatch('not-an-id', user)).toBeNull();
    expect(await methods.getBatchById(id)).toBeTruthy();
    expect(await methods.getBatchById('not-an-id')).toBeNull();
    expect(
      await methods.listBatches({ userId: user, tenantId: 'tenant-1', limit: 1 }),
    ).toMatchObject({
      data: [expect.objectContaining({ status: 'validating' })],
      hasMore: false,
    });
    expect(await methods.listBatches({ userId: user, limit: 0 })).toMatchObject({
      data: expect.any(Array),
    });
    expect(await methods.listPendingBatches()).toHaveLength(1);

    const started = await methods.startBatch(id);
    expect(started?.status).toBe('in_progress');
    expect(await methods.startBatch('not-an-id')).toBeNull();
    expect(await methods.updateBatch('not-an-id', { status: 'completed' })).toBeNull();
    const updated = await methods.updateBatch(id, {
      status: 'finalizing',
      requestCounts: { total: 2, completed: 1, failed: 0 },
    });
    expect(updated?.status).toBe('finalizing');

    const withRequest = await methods.updateBatchRequest(id, 'a', {
      status: 'completed',
      response: { status_code: 200, body: { ok: true } },
    });
    expect(withRequest?.requests?.[0]?.status).toBe('completed');
    expect(await methods.updateBatchRequest('not-an-id', 'a', { status: 'failed' })).toBeNull();

    const cancelled = await methods.cancelBatch(id, user);
    expect(cancelled?.status).toBe('cancelled');
    expect(await methods.cancelBatch('not-an-id', user)).toBeNull();
  });
});
