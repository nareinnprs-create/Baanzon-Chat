import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createOfficeDocumentMethods, OFFICE_DOCUMENT_TITLE_MAX_LENGTH } from './officeDocument';
import { createOfficeDocumentModel } from '~/models/officeDocument';

jest.setTimeout(60000);

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createOfficeDocumentMethods>;

const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongoServer.getUri());
  const OfficeDocument = createOfficeDocumentModel(mongoose);
  await OfficeDocument.init();
  methods = createOfficeDocumentMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await mongoose.models.OfficeDocument.deleteMany({});
});

describe('officeDocument methods', () => {
  it('creates a document with trimmed title and default export metadata', async () => {
    const created = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: '  Project brief  ',
      content: { blocks: [{ id: 'b1', type: 'paragraph', text: 'Hello' }] },
    });
    expect(created.title).toBe('Project brief');
    expect(created.kind).toBe('doc');
    expect(created.content).toEqual({ blocks: [{ id: 'b1', type: 'paragraph', text: 'Hello' }] });
    expect(created.exportCount).toBe(0);
    expect(created.lastExportFormat).toBeNull();
    expect(created.lastExportedAt).toBeNull();
  });

  it('rejects invalid user ids and kinds', async () => {
    await expect(
      methods.createOfficeDocument({ user: 'bad', kind: 'doc', title: 'X' }),
    ).rejects.toThrow(/user/i);
    await expect(
      methods.createOfficeDocument({
        user: userId,
        kind: 'pdf' as unknown as 'doc',
        title: 'X',
      }),
    ).rejects.toThrow(/kind/i);
  });

  it('reads, lists (optionally by kind) and scopes by owner', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: 'Doc',
      content: { blocks: [] },
    });
    await methods.createOfficeDocument({
      user: userId,
      kind: 'sheet',
      title: 'Sheet',
      content: { columns: [], rows: [] },
    });
    await methods.createOfficeDocument({
      user: otherUserId,
      kind: 'doc',
      title: 'Other',
      content: { blocks: [] },
    });

    const id = doc._id!.toString();
    expect((await methods.getOfficeDocument(userId, id))?.title).toBe('Doc');
    expect(await methods.getOfficeDocument(otherUserId, id)).toBeNull();
    expect(await methods.getOfficeDocument(userId, 'bad')).toBeNull();

    const all = await methods.listOfficeDocuments(userId);
    expect(all).toHaveLength(2);
    const docs = await methods.listOfficeDocuments(userId, { kind: 'doc' });
    expect(docs).toHaveLength(1);
    expect(docs[0].title).toBe('Doc');
    expect(await methods.listOfficeDocuments('bad')).toEqual([]);
    const limited = await methods.listOfficeDocuments(userId, { limit: 1 });
    expect(limited).toHaveLength(1);
  });

  it('updates title and content, preserving ownership', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'slides',
      title: 'Deck',
      content: { slides: [] },
    });
    const id = doc._id!.toString();

    const updated = await methods.updateOfficeDocument(userId, id, {
      title: 'New deck',
      content: { slides: [{ id: 's1', layout: 'title', title: 'Hi', bullets: [] }] },
    });
    expect(updated?.title).toBe('New deck');
    expect(updated?.content).toEqual({
      slides: [{ id: 's1', layout: 'title', title: 'Hi', bullets: [] }],
    });

    expect(await methods.updateOfficeDocument(otherUserId, id, { title: 'Hijack' })).toBeNull();
    const noop = await methods.updateOfficeDocument(userId, id, {});
    expect(noop?.title).toBe('New deck');
    const longTitle = await methods.updateOfficeDocument(userId, id, {
      title: 'x'.repeat(OFFICE_DOCUMENT_TITLE_MAX_LENGTH + 20),
    });
    expect(longTitle?.title.length).toBe(OFFICE_DOCUMENT_TITLE_MAX_LENGTH);
  });

  it('applies updates only while baseUpdatedAt still matches the stored document', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: 'Concurrent',
      content: { blocks: [] },
    });
    const id = doc._id!.toString();
    const baseUpdatedAt = (doc.updatedAt as Date).toISOString();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const fresh = await methods.updateOfficeDocument(userId, id, {
      title: 'Fresh edit',
      baseUpdatedAt,
    });
    expect(fresh?.title).toBe('Fresh edit');

    const stale = await methods.updateOfficeDocument(userId, id, {
      title: 'Stale edit',
      baseUpdatedAt,
    });
    expect(stale).toBeNull();
    expect((await methods.getOfficeDocument(userId, id))?.title).toBe('Fresh edit');

    const invalid = await methods.updateOfficeDocument(userId, id, {
      title: 'Bad base',
      baseUpdatedAt: 'not-a-date',
    });
    expect(invalid).toBeNull();
  });

  it('appends comments for the owner and scopes them to the document owner', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: 'Review',
      content: { blocks: [] },
    });
    const id = doc._id!.toString();

    const commented = await methods.addOfficeComment(userId, id, {
      authorId: 'author-1',
      authorName: '  Ada  ',
      text: '  Please tighten the intro.  ',
    });
    expect(commented?.comments).toHaveLength(1);
    expect(commented?.comments?.[0]).toMatchObject({
      authorId: 'author-1',
      authorName: 'Ada',
      text: 'Please tighten the intro.',
    });
    expect(typeof commented?.comments?.[0]?.id).toBe('string');
    expect(commented?.comments?.[0]?.createdAt).toBeInstanceOf(Date);

    expect(
      await methods.addOfficeComment(otherUserId, id, { authorId: 'intruder', text: 'Hi' }),
    ).toBeNull();
    expect(
      await methods.addOfficeComment(userId, id, { authorId: 'author-1', text: '   ' }),
    ).toBeNull();
  });

  it('updates and deletes comments only for the document owner and comment author', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: 'Review',
      content: { blocks: [] },
    });
    const id = doc._id!.toString();
    const commented = await methods.addOfficeComment(userId, id, {
      authorId: 'author-1',
      authorName: 'Ada',
      text: 'Original text',
    });
    const commentId = commented!.comments![0].id!;

    expect(
      await methods.updateOfficeComment(otherUserId, id, commentId, {
        authorId: 'author-1',
        text: 'Hijack',
      }),
    ).toBeNull();
    expect(
      await methods.updateOfficeComment(userId, id, commentId, {
        authorId: 'intruder',
        text: 'Hijack',
      }),
    ).toBeNull();
    expect(
      await methods.updateOfficeComment(userId, id, commentId, {
        authorId: 'author-1',
        text: '   ',
      }),
    ).toBeNull();

    const updated = await methods.updateOfficeComment(userId, id, commentId, {
      authorId: 'author-1',
      text: '  Edited text  ',
    });
    expect(updated?.comments?.[0]).toMatchObject({ id: commentId, text: 'Edited text' });
    expect(updated?.comments).toHaveLength(1);

    expect(await methods.deleteOfficeComment(otherUserId, id, commentId, 'author-1')).toBeNull();
    expect(await methods.deleteOfficeComment(userId, id, commentId, 'intruder')).toBeNull();
    expect((await methods.getOfficeDocument(userId, id))?.comments).toHaveLength(1);

    const removed = await methods.deleteOfficeComment(userId, id, commentId, 'author-1');
    expect(removed?.comments).toEqual([]);
    expect(await methods.deleteOfficeComment(userId, id, commentId, 'author-1')).toBeNull();
  });

  it('duplicates a document with deep-cloned content and an incremented title', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'sheet',
      title: 'Budget',
      content: {
        columns: [{ id: 'c1', label: 'Item' }],
        rows: [{ id: 'r1', cells: { c1: 'Hosting' } }],
      },
    });
    const id = doc._id!.toString();
    const copy = await methods.duplicateOfficeDocument(userId, id);
    expect(copy?.title).toBe('Budget (Copy)');
    expect(copy?.kind).toBe('sheet');
    expect(copy?.content).toEqual(doc.content);
    expect(copy?.content).not.toBe(doc.content);
    expect(copy?.exportCount).toBe(0);

    const named = await methods.duplicateOfficeDocument(userId, id, 'Q2 Budget');
    expect(named?.title).toBe('Q2 Budget');
    expect(await methods.duplicateOfficeDocument(otherUserId, id)).toBeNull();
    expect(await methods.duplicateOfficeDocument(userId, 'bad')).toBeNull();
  });

  it('records export metadata and deletes owned documents', async () => {
    const doc = await methods.createOfficeDocument({
      user: userId,
      kind: 'doc',
      title: 'Export me',
      content: { blocks: [] },
    });
    const id = doc._id!.toString();

    const exported = await methods.recordOfficeExport(userId, id, 'docx');
    expect(exported?.lastExportFormat).toBe('docx');
    expect(exported?.exportCount).toBe(1);
    expect(exported?.lastExportedAt).toBeInstanceOf(Date);

    const again = await methods.recordOfficeExport(userId, id, 'docx');
    expect(again?.exportCount).toBe(2);
    expect(await methods.recordOfficeExport(otherUserId, id, 'docx')).toBeNull();
    expect(await methods.recordOfficeExport(userId, id, 'pptx')).toBeNull();

    const html = await methods.recordOfficeExport(userId, id, 'html');
    expect(html?.lastExportFormat).toBe('html');
    expect(html?.exportCount).toBe(3);

    const pdf = await methods.recordOfficeExport(userId, id, 'pdf');
    expect(pdf?.lastExportFormat).toBe('pdf');
    expect(pdf?.exportCount).toBe(4);

    expect(await methods.deleteOfficeDocument(otherUserId, id)).toBe(false);
    expect(await methods.deleteOfficeDocument(userId, id)).toBe(true);
    expect(await methods.getOfficeDocument(userId, id)).toBeNull();
  });
});
