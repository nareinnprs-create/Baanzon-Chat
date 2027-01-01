import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  buildUserExportFileName,
  createFileUserExportStorage,
  createMemoryUserExportStore,
  createMongoUserExportCollector,
  createS3UserExportStorage,
  createUserExportHandlers,
  createUserExportQueue,
} from './export';

function fakeResponse() {
  const headers: Record<string, string> = {};
  const json = jest.fn();
  const send = jest.fn();
  const status = jest.fn((code: number) => {
    (res as { statusCode?: number }).statusCode = code;
    return res;
  });
  const res = {
    statusCode: 200,
    status,
    json,
    send,
    setHeader: jest.fn((key: string, value: string) => {
      headers[key] = value;
    }),
  } as unknown as Response & { statusCode?: number };
  return { res, status, json, send, headers };
}

function request(userId = 'user-1', params: Record<string, string> = {}): ServerRequest {
  return { user: { id: userId, tenantId: 'tenant-a' }, params } as unknown as ServerRequest;
}

describe('user export queue', () => {
  it('processes an export in the background, enforces ownership and expires files', async () => {
    let current = new Date('2026-01-01T00:00:00.000Z');
    const now = () => current;
    const store = createMemoryUserExportStore();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-export-test-'));
    const storage = createFileUserExportStorage(dir);
    const collect = jest.fn(async (userId: string) => ({
      profile: { id: userId, email: 'ada@example.com' },
      conversations: [{ conversationId: 'c1' }],
    }));
    const queue = createUserExportQueue({
      store,
      storage,
      collect,
      now,
      ttlMs: 60_000,
      newId: () => 'exp-1',
    });

    const queued = await queue.enqueue({ userId: 'user-1', tenantId: 'tenant-a' });
    expect(queued.status).toBe('pending');
    // Idempotent while an export is already active.
    expect((await queue.enqueue({ userId: 'user-1' })).id).toBe('exp-1');

    await queue.drain();
    const done = await queue.getStatus('user-1', 'exp-1');
    expect(done).toMatchObject({
      status: 'completed',
      fileName: buildUserExportFileName('user-1', 'exp-1'),
      expiresAt: '2026-01-01T00:01:00.000Z',
    });
    expect(done?.sizeBytes).toBeGreaterThan(0);
    expect(collect).toHaveBeenCalledTimes(1);

    // Other users cannot read the job or its file.
    expect(await queue.getStatus('user-2', 'exp-1')).toBeNull();
    expect(await queue.getDownload('user-2', 'exp-1')).toBeNull();

    const downloaded = await queue.getDownload('user-1', 'exp-1');
    expect(JSON.parse(downloaded?.content ?? '{}')).toMatchObject({
      exportedAt: '2026-01-01T00:00:00.000Z',
      profile: { id: 'user-1' },
    });
    const filePath = path.join(dir, done!.fileName!);
    await expect(fs.readFile(filePath, 'utf8')).resolves.toContain('ada@example.com');

    // After TTL the status flips to expired and the file is removed.
    current = new Date('2026-01-01T00:02:00.000Z');
    const expired = await queue.getStatus('user-1', 'exp-1');
    expect(expired?.status).toBe('expired');
    await expect(fs.access(filePath)).rejects.toThrow();

    const sweep = await queue.sweepExpired();
    expect(sweep.expired).toBe(0);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('marks failed jobs without leaving a file and sweeps expired files', async () => {
    let current = new Date('2026-01-01T00:00:00.000Z');
    const store = createMemoryUserExportStore();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-export-test-'));
    const storage = createFileUserExportStorage(dir);
    const failing = createUserExportQueue({
      store,
      storage,
      collect: async () => {
        throw new Error('mongo down');
      },
      now: () => current,
      newId: () => 'exp-fail',
    });
    await failing.enqueue({ userId: 'user-1' });
    await failing.drain();
    expect(await failing.getStatus('user-1', 'exp-fail')).toMatchObject({
      status: 'failed',
      error: 'mongo down',
    });

    const ok = createUserExportQueue({
      store,
      storage,
      collect: async () => ({ profile: { id: 'user-1' } }),
      now: () => current,
      ttlMs: 1_000,
      newId: () => 'exp-ok',
    });
    await ok.enqueue({ userId: 'user-2' });
    await ok.drain();
    current = new Date('2026-01-01T00:00:05.000Z');
    expect(await ok.sweepExpired()).toEqual({ expired: 1, removed: 0 });
    expect(await ok.getStatus('user-2', 'exp-ok')).toMatchObject({ status: 'expired' });
    const fileName = buildUserExportFileName('user-2', 'exp-ok');
    await expect(fs.access(path.join(dir, fileName))).rejects.toThrow();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('rejects unsafe storage paths', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-export-test-'));
    const storage = createFileUserExportStorage(dir);
    await expect(storage.write('../escape.json', '{}')).rejects.toThrow(/Invalid/);
    await expect(storage.read('nested/file.json')).rejects.toThrow(/Invalid/);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('resumes pending jobs and resets interrupted processing jobs at boot', async () => {
    const store = createMemoryUserExportStore();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-export-test-'));
    const storage = createFileUserExportStorage(dir);
    const collect = jest.fn(async (userId: string) => ({ profile: { id: userId } }));
    store.insert({
      id: 'exp-pending',
      userId: 'user-1',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    store.insert({
      id: 'exp-processing',
      userId: 'user-2',
      status: 'processing',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      startedAt: '2026-01-01T00:00:01.000Z',
    });
    const queue = createUserExportQueue({ store, storage, collect });
    await expect(queue.resumePending()).resolves.toBe(2);
    await queue.drain();
    expect(collect).toHaveBeenCalledTimes(2);
    expect(await queue.getStatus('user-1', 'exp-pending')).toMatchObject({ status: 'completed' });
    expect(await queue.getStatus('user-2', 'exp-processing')).toMatchObject({
      status: 'completed',
    });
    await expect(queue.resumePending()).resolves.toBe(0);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('stores exports in object storage with confined keys', async () => {
    const objects = new Map<string, string>();
    const commands: Array<{ kind: string; input: Record<string, unknown> }> = [];
    class PutObjectCommand {
      kind = 'put';
      constructor(public input: Record<string, unknown>) {}
    }
    class GetObjectCommand {
      kind = 'get';
      constructor(public input: Record<string, unknown>) {}
    }
    class DeleteObjectCommand {
      kind = 'delete';
      constructor(public input: Record<string, unknown>) {}
    }
    class S3Client {
      async send(command: unknown) {
        const { kind, input } = command as { kind: string; input: Record<string, unknown> };
        commands.push({ kind, input });
        const key = String(input.Key);
        if (kind === 'put') {
          objects.set(key, String(input.Body));
          return {};
        }
        if (kind === 'get') {
          const value = objects.get(key);
          if (value == null) throw new Error('NoSuchKey');
          return { Body: { transformToString: async () => value } };
        }
        objects.delete(key);
        return {};
      }
    }
    const storage = createS3UserExportStorage({
      bucket: 'exports-bucket',
      prefix: 'tenant/exports',
      client: new S3Client(),
      sdk: {
        S3Client: S3Client as never,
        PutObjectCommand: PutObjectCommand as never,
        GetObjectCommand: GetObjectCommand as never,
        DeleteObjectCommand: DeleteObjectCommand as never,
      },
    });
    const written = await storage.write('user-1-exp.json', '{"ok":true}');
    expect(written).toEqual({ fileName: 'user-1-exp.json', sizeBytes: 11 });
    expect(objects.get('tenant/exports/user-1-exp.json')).toBe('{"ok":true}');
    expect(await storage.read('user-1-exp.json')).toBe('{"ok":true}');
    await storage.remove('user-1-exp.json');
    expect(objects.size).toBe(0);
    await storage.remove('missing.json');
    await expect(storage.write('../escape.json', '{}')).rejects.toThrow(/Invalid/);
    expect(commands[0].input).toMatchObject({ Bucket: 'exports-bucket' });
  });
});

describe('user export HTTP handlers', () => {
  it('creates, reports status and downloads with ownership checks', async () => {
    let current = new Date('2026-01-01T00:00:00.000Z');
    const store = createMemoryUserExportStore();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'user-export-test-'));
    const queue = createUserExportQueue({
      store,
      storage: createFileUserExportStorage(dir),
      collect: async () => ({ profile: { id: 'user-1' } }),
      now: () => current,
      newId: () => 'exp-http',
    });
    const handlers = createUserExportHandlers({ queue });

    const createRes = fakeResponse();
    await handlers.create(request('user-1'), createRes.res);
    expect(createRes.status).toHaveBeenCalledWith(202);
    expect(createRes.json.mock.calls[0][0].export).toMatchObject({
      id: 'exp-http',
      status: 'pending',
    });
    expect(createRes.json.mock.calls[0][0].export.fileName).toBeUndefined();

    const notReady = fakeResponse();
    await handlers.download(request('user-1', { id: 'exp-http' }), notReady.res);
    expect(notReady.status).toHaveBeenCalledWith(409);

    await queue.drain();

    const otherUser = fakeResponse();
    await handlers.status(request('user-2', { id: 'exp-http' }), otherUser.res);
    expect(otherUser.status).toHaveBeenCalledWith(404);

    const statusRes = fakeResponse();
    await handlers.status(request('user-1', { id: 'exp-http' }), statusRes.res);
    expect(statusRes.status).toHaveBeenCalledWith(200);
    expect(statusRes.json.mock.calls[0][0].export.status).toBe('completed');

    const download = fakeResponse();
    await handlers.download(request('user-1', { id: 'exp-http' }), download.res);
    expect(download.status).toHaveBeenCalledWith(200);
    expect(download.headers['Content-Disposition']).toContain('baanzon-export.json');
    expect(JSON.parse(download.send.mock.calls[0][0])).toMatchObject({
      profile: { id: 'user-1' },
    });

    current = new Date('2026-01-02T00:00:00.000Z');
    const expired = fakeResponse();
    await handlers.download(request('user-1', { id: 'exp-http' }), expired.res);
    expect(expired.status).toHaveBeenCalledWith(410);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe('createMongoUserExportCollector', () => {
  it('collects profile, conversations, messages and billing without secrets', async () => {
    const calls: Array<{
      collection: string;
      filter: Record<string, unknown>;
      options?: Record<string, unknown>;
    }> = [];
    const rows: Record<string, Record<string, unknown>[]> = {
      conversations: [{ conversationId: 'c1' }],
      messages: [{ messageId: 'm1' }],
      subscriptions: [{ plan: 'pro' }],
      balances: [{ tokenCredits: 5 }],
      transactions: [{ amount: 1 }],
    };
    const db = {
      collection(name: string) {
        return {
          async findOne(filter: Record<string, unknown>, options?: Record<string, unknown>) {
            calls.push({ collection: name, filter, options });
            return { _id: 'oid', email: 'ada@example.com' };
          },
          find(filter: Record<string, unknown>) {
            calls.push({ collection: name, filter });
            const cursor = {
              sort() {
                return cursor;
              },
              async toArray() {
                return rows[name] ?? [];
              },
            };
            return cursor;
          },
        };
      },
    };
    const collect = createMongoUserExportCollector({
      db: db as never,
      toObjectId: (value) => `oid:${value}`,
    });
    const data = await collect('user-1');
    expect(data).toMatchObject({
      profile: { email: 'ada@example.com' },
      conversations: [{ conversationId: 'c1' }],
      messages: [{ messageId: 'm1' }],
      billing: {
        subscriptions: [{ plan: 'pro' }],
        balances: [{ tokenCredits: 5 }],
        transactions: [{ amount: 1 }],
      },
    });
    const userCall = calls.find((call) => call.collection === 'users');
    expect(userCall?.options).toMatchObject({
      projection: expect.objectContaining({
        totpSecret: 0,
        pendingTotpSecret: 0,
        backupCodes: 0,
        pendingBackupCodes: 0,
        password: 0,
        refreshTokens: 0,
      }),
    });
  });
});
