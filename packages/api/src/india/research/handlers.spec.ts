import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import {
  createIndiaResearchHandlers,
  INDIA_RESEARCH_KINDS,
  type IndiaRecordLike,
  type IndiaRecordStore,
} from './handlers';

interface StoredRecord extends IndiaRecordLike {
  kind: string;
  user: string;
}

function createStore() {
  let seq = 0;
  const records: StoredRecord[] = [];
  const now = () => new Date(2026, 0, 1).toISOString();
  const store: IndiaRecordStore = {
    createIndiaRecord: jest.fn(async (userId, kind, data) => {
      seq += 1;
      const record: StoredRecord = {
        id: `rec-${seq}`,
        user: userId,
        kind,
        data: { ...data },
        createdAt: now(),
        updatedAt: now(),
      };
      records.push(record);
      return {
        id: record.id,
        data: record.data,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
    }),
    listIndiaRecords: jest.fn(async (userId, kind, options) => {
      const limit = options?.limit ?? 50;
      return records
        .filter((record) => record.user === userId && record.kind === kind)
        .slice(-limit)
        .reverse()
        .map((record) => ({
          id: record.id,
          data: record.data,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        }));
    }),
    getIndiaRecord: jest.fn(async (userId, kind, id) => {
      const record = records.find(
        (item) => item.id === id && item.user === userId && item.kind === kind,
      );
      return record
        ? {
            id: record.id,
            data: record.data,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
          }
        : null;
    }),
    updateIndiaRecord: jest.fn(async (userId, kind, id, patch) => {
      const record = records.find(
        (item) => item.id === id && item.user === userId && item.kind === kind,
      );
      if (!record) {
        return null;
      }
      record.data = { ...record.data, ...patch };
      record.updatedAt = now();
      return {
        id: record.id,
        data: record.data,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      };
    }),
    deleteIndiaRecord: jest.fn(async (userId, kind, id) => {
      const index = records.findIndex(
        (item) => item.id === id && item.user === userId && item.kind === kind,
      );
      if (index === -1) {
        return false;
      }
      records.splice(index, 1);
      return true;
    }),
  };
  return { store, records };
}

function createRes() {
  const res: Record<string, jest.Mock> = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res as unknown as Response & { status: jest.Mock; json: jest.Mock };
}

function createReq(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1' },
    body: {},
    params: {},
    query: {},
    ...overrides,
  } as unknown as ServerRequest;
}

describe('India research handlers', () => {
  it('requires a db store and rejects unauthenticated requests', async () => {
    expect(() =>
      createIndiaResearchHandlers({ db: undefined as unknown as IndiaRecordStore }),
    ).toThrow('require a db store');
    const { store } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });
    const res = createRes();
    await handlers.listPapers(createReq({ user: undefined }), res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: 'Unauthorized' });
  });

  it('supports paper CRUD, import, export and matrix', async () => {
    const { store } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    const badRes = createRes();
    await handlers.createPaper(createReq({ body: { authors: ['A B'] } }), badRes);
    expect(badRes.status).toHaveBeenCalledWith(400);

    const createResObj = createRes();
    await handlers.createPaper(
      createReq({
        body: {
          title: 'Digital payments in rural India',
          authors: 'Asha Rao and Vikram Singh',
          year: 2022,
          journal: 'Journal of Indian Economics',
          themes: ['Financial inclusion'],
          methodology: 'Survey',
          findings: 'UPI adoption grew.',
          limitations: 'Two districts only.',
        },
      }),
      createResObj,
    );
    expect(createResObj.status).toHaveBeenCalledWith(201);
    const created = createResObj.json.mock.calls[0][0].paper;
    expect(created.id).toBe('rec-1');
    expect(created.authors).toEqual(['Asha Rao', 'Vikram Singh']);

    const listRes = createRes();
    await handlers.listPapers(createReq({ query: { limit: '10' } }), listRes);
    expect(listRes.json.mock.calls[0][0].papers).toHaveLength(1);

    const patchRes = createRes();
    await handlers.updatePaper(
      createReq({ params: { id: 'rec-1' }, body: { title: 'Updated title', rating: 4 } }),
      patchRes,
    );
    expect(patchRes.json.mock.calls[0][0].paper).toMatchObject({
      title: 'Updated title',
      rating: 4,
      authors: ['Asha Rao', 'Vikram Singh'],
    });

    const missingRes = createRes();
    await handlers.updatePaper(
      createReq({ params: { id: 'nope' }, body: { title: 'X' } }),
      missingRes,
    );
    expect(missingRes.status).toHaveBeenCalledWith(404);

    const importBadFormat = createRes();
    await handlers.importPapers(
      createReq({ body: { format: 'csv', content: 'x' } }),
      importBadFormat,
    );
    expect(importBadFormat.status).toHaveBeenCalledWith(400);

    const importEmpty = createRes();
    await handlers.importPapers(
      createReq({ body: { format: 'ris', content: 'no entries' } }),
      importEmpty,
    );
    expect(importEmpty.status).toHaveBeenCalledWith(400);

    const importRes = createRes();
    await handlers.importPapers(
      createReq({
        body: {
          format: 'ris',
          content: 'TY  - JOUR\nTI  - AI underwriting\nAU  - Patel, Neha\nPY  - 2024\nER  -',
        },
      }),
      importRes,
    );
    expect(importRes.status).toHaveBeenCalledWith(201);
    expect(importRes.json.mock.calls[0][0].imported).toBe(1);

    const exportRes = createRes();
    await handlers.exportPapers(createReq({ query: { format: 'ris' } }), exportRes);
    expect(exportRes.json.mock.calls[0][0].content).toContain('TY  - JOUR');

    const csvRes = createRes();
    await handlers.exportPapers(createReq({ query: { format: 'csv' } }), csvRes);
    expect(csvRes.status).not.toHaveBeenCalledWith(400);
    expect(csvRes.json.mock.calls[0][0]).toMatchObject({ format: 'csv' });
    expect(csvRes.json.mock.calls[0][0].content).toContain('Updated title');

    const exportBad = createRes();
    await handlers.exportPapers(createReq({ query: { format: 'xml' } }), exportBad);
    expect(exportBad.status).toHaveBeenCalledWith(400);

    const matrixRes = createRes();
    await handlers.getMatrix(createReq(), matrixRes);
    const matrix = matrixRes.json.mock.calls[0][0].matrix;
    expect(matrix.totalPapers).toBe(2);
    expect(
      matrix.themes.some((theme: { theme: string }) => theme.theme === 'Financial inclusion'),
    ).toBe(true);

    const deleteRes = createRes();
    await handlers.deletePaper(createReq({ params: { id: 'rec-1' } }), deleteRes);
    expect(deleteRes.json).toHaveBeenCalledWith({ ok: true });
    const deleteAgain = createRes();
    await handlers.deletePaper(createReq({ params: { id: 'rec-1' } }), deleteAgain);
    expect(deleteAgain.status).toHaveBeenCalledWith(404);
  });

  it('supports thesis chapters, supervisor comments, originality and formatting', async () => {
    const { store } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    const badChapter = createRes();
    await handlers.createChapter(createReq({ body: { content: 'text' } }), badChapter);
    expect(badChapter.status).toHaveBeenCalledWith(400);

    const createResObj = createRes();
    await handlers.createChapter(
      createReq({ body: { chapterNo: 1, title: 'Introduction', content: 'Hello world' } }),
      createResObj,
    );
    expect(createResObj.status).toHaveBeenCalledWith(201);
    expect(createResObj.json.mock.calls[0][0].chapter.wordCount).toBe(2);

    const secondRes = createRes();
    await handlers.createChapter(
      createReq({ body: { chapterNo: 0, title: 'Abstract-ish', content: 'More text' } }),
      secondRes,
    );
    expect(secondRes.json.mock.calls[0][0].chapter.chapterNo).toBe(1);

    const listRes = createRes();
    await handlers.listChapters(createReq(), listRes);
    expect(listRes.json.mock.calls[0][0].chapters).toHaveLength(2);

    const patchRes = createRes();
    await handlers.updateChapter(
      createReq({ params: { id: 'rec-1' }, body: { content: 'Hello world again' } }),
      patchRes,
    );
    expect(patchRes.json.mock.calls[0][0].chapter).toMatchObject({
      version: 2,
      wordCount: 3,
    });

    const missingChapter = createRes();
    await handlers.updateChapter(createReq({ params: { id: 'nope' }, body: {} }), missingChapter);
    expect(missingChapter.status).toHaveBeenCalledWith(404);

    const commentBad = createRes();
    await handlers.addComment(createReq({ params: { id: 'rec-1' }, body: {} }), commentBad);
    expect(commentBad.status).toHaveBeenCalledWith(400);

    const commentMissing = createRes();
    await handlers.addComment(
      createReq({ params: { id: 'nope' }, body: { text: 'Add citation' } }),
      commentMissing,
    );
    expect(commentMissing.status).toHaveBeenCalledWith(404);

    const commentRes = createRes();
    await handlers.addComment(
      createReq({ params: { id: 'rec-1' }, body: { text: 'Add citation', author: 'Dr. Singh' } }),
      commentRes,
    );
    expect(commentRes.status).toHaveBeenCalledWith(201);
    expect(commentRes.json.mock.calls[0][0].comment).toMatchObject({
      chapterId: 'rec-1',
      text: 'Add citation',
      author: 'Dr. Singh',
    });
    expect(store.createIndiaRecord).toHaveBeenCalledWith(
      'user-1',
      INDIA_RESEARCH_KINDS.comment,
      expect.objectContaining({ chapterId: 'rec-1' }),
    );

    const originalityBad = createRes();
    await handlers.checkOriginality(createReq({ body: { text: '  ' } }), originalityBad);
    expect(originalityBad.status).toHaveBeenCalledWith(400);
    const originalityRes = createRes();
    await handlers.checkOriginality(
      createReq({ body: { text: 'Rural adoption grew (Rao, 2022). Trust improved [1].' } }),
      originalityRes,
    );
    expect(originalityRes.json.mock.calls[0][0].citationCoverage.citations).toBe(2);

    const formatBad = createRes();
    await handlers.formatThesis(createReq({ body: {} }), formatBad);
    expect(formatBad.status).toHaveBeenCalledWith(400);
    const formatRes = createRes();
    await handlers.formatThesis(
      createReq({
        body: {
          text: 'CHAPTER 1 INTRODUCTION\nBody text.\n\nReferences\nRao, A. (2022). Paper.',
          style: 'phd',
          title: 'My Thesis',
          author: 'Asha Rao',
        },
      }),
      formatRes,
    );
    expect(formatRes.json.mock.calls[0][0].markdown).toContain('## CHAPTER I');

    const deleteRes = createRes();
    await handlers.deleteChapter(createReq({ params: { id: 'rec-1' } }), deleteRes);
    expect(deleteRes.json).toHaveBeenCalledWith({ ok: true });
    const deleteMissing = createRes();
    await handlers.deleteChapter(createReq({ params: { id: 'rec-1' } }), deleteMissing);
    expect(deleteMissing.status).toHaveBeenCalledWith(404);
  });

  it('runs founder validation with optional LLM fallback and persists results', async () => {
    const { store, records } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    const badRes = createRes();
    await handlers.validateIdea(createReq({ body: {} }), badRes);
    expect(badRes.status).toHaveBeenCalledWith(400);

    const res = createRes();
    await handlers.validateIdea(
      createReq({
        body: {
          idea: 'UPI based lending app for kirana shops in India',
          market: { location: 'Pune', averagePriceInr: 299 },
        },
      }),
      res,
    );
    const payload = res.json.mock.calls[0][0];
    expect(payload.sector.key).toBe('fintech');
    expect(payload.recommendation.verdict).toBeDefined();
    expect(payload.recordId).toBeDefined();
    expect(payload.aiNarrative).toBeUndefined();
    expect(records.some((record) => record.kind === INDIA_RESEARCH_KINDS.validation)).toBe(true);

    const llm = { complete: jest.fn().mockResolvedValue('Second opinion narrative.') };
    const withLlm = createIndiaResearchHandlers({ db: store, llm });
    const llmRes = createRes();
    await withLlm.validateIdea(
      createReq({ body: { idea: 'Edtech exam prep app for students' } }),
      llmRes,
    );
    expect(llmRes.json.mock.calls[0][0].aiNarrative).toBe('Second opinion narrative.');
    expect(llm.complete).toHaveBeenCalledWith(expect.stringContaining('Edtech'));

    const failingLlm = { complete: jest.fn().mockRejectedValue(new Error('gateway down')) };
    const fallbackHandlers = createIndiaResearchHandlers({ db: store, llm: failingLlm });
    const fallbackRes = createRes();
    await fallbackHandlers.validateIdea(
      createReq({ body: { idea: 'Edtech exam prep app for students' } }),
      fallbackRes,
    );
    expect(fallbackRes.json.mock.calls[0][0].aiNarrative).toBeUndefined();
    expect(fallbackRes.json.mock.calls[0][0].sector.label).toBe('EdTech');
  });

  it('creates business plans and matches schemes', async () => {
    const { store } = createStore();
    const handlers = createIndiaResearchHandlers({ db: store });

    const badPlan = createRes();
    await handlers.createBusinessPlan(createReq({ body: {} }), badPlan);
    expect(badPlan.status).toHaveBeenCalledWith(400);

    const planRes = createRes();
    await handlers.createBusinessPlan(
      createReq({ body: { idea: 'Cloud kitchen for tiffin in Pune', includeFinancials: false } }),
      planRes,
    );
    const plan = planRes.json.mock.calls[0][0];
    expect(plan.sections).toHaveLength(13);
    expect(plan.financials).toBeNull();
    expect(plan.recordId).toBeDefined();

    const badMatch = createRes();
    await handlers.matchSchemes(createReq({ body: { profile: 'not-an-object' } }), badMatch);
    expect(badMatch.status).toHaveBeenCalledWith(400);

    const matchRes = createRes();
    await handlers.matchSchemes(
      createReq({ body: { profile: { sector: 'service', age: 25, loanAmountInr: 300000 } } }),
      matchRes,
    );
    const match = matchRes.json.mock.calls[0][0];
    expect(match.summary.eligible + match.summary.likely + match.summary.needsInfo).toBeGreaterThan(
      0,
    );
    expect(match.recordId).toBeDefined();

    const schemesRes = createRes();
    await handlers.listSchemes(createReq(), schemesRes);
    expect(schemesRes.json.mock.calls[0][0].schemes).toHaveLength(10);
    expect(schemesRes.json.mock.calls[0][0].count).toBe(10);
  });

  it('returns 500 when storage fails', async () => {
    const { store } = createStore();
    store.listIndiaRecords = jest.fn().mockRejectedValue(new Error('db down'));
    const handlers = createIndiaResearchHandlers({ db: store });
    const res = createRes();
    await handlers.listPapers(createReq(), res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: 'Failed to list papers' });
  });
});
