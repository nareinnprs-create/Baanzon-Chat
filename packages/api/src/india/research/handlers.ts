import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import {
  computeFinancials,
  generateBusinessPlan,
  getSchemeCatalog,
  matchSchemes,
  validateIdea,
  type BusinessPlanInput,
  type FinancialResult,
  type IdeaValidationInput,
  type SchemeMatchResult,
} from './founder';
import {
  checkOriginality,
  formatThesis,
  normalizeChapter,
  normalizeChapterPatch,
  normalizeComment,
  type ChapterInput,
  type CommentInput,
  type ThesisChapter,
} from './thesis';
import {
  buildLiteratureMatrix,
  exportPapers,
  normalizePaper,
  normalizePaperPatch,
  parseImport,
  type Paper,
  type PaperInput,
  type StoredPaper,
} from './papers';
import {
  createCitationLookupAdapter,
  createOriginalityProviderAdapter,
  type CitationLookupAdapter,
  type OriginalityProviderAdapter,
} from './adapters';
import {
  exportFinancialModel,
  generateBankDpr,
  listBankDprTemplates,
  type BankDprInput,
} from './founderDpr';

export const INDIA_RESEARCH_KINDS = {
  paper: 'india_research_paper',
  chapter: 'india_thesis_chapter',
  comment: 'india_thesis_comment',
  validation: 'india_founder_validation',
  businessPlan: 'india_business_plan',
  schemeMatch: 'india_scheme_match',
  bankDpr: 'india_bank_dpr',
} as const;

export interface IndiaRecordLike {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface IndiaRecordStore {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<IndiaRecordLike>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: { limit?: number; filter?: Record<string, unknown>; sort?: 'asc' | 'desc' },
  ): Promise<IndiaRecordLike[]>;
  getIndiaRecord(userId: string, kind: string, id: string): Promise<IndiaRecordLike | null>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<IndiaRecordLike | null>;
  deleteIndiaRecord(userId: string, kind: string, id: string): Promise<boolean>;
}

export interface ResearchLlm {
  complete(prompt: string, signal?: AbortSignal): Promise<string>;
}

export interface IndiaResearchHandlerDeps {
  db: IndiaRecordStore;
  llm?: ResearchLlm;
  citationAdapter?: CitationLookupAdapter;
  originalityAdapter?: OriginalityProviderAdapter;
}

export interface IndiaResearchHandlers {
  listPapers: (req: ServerRequest, res: Response) => Promise<Response | void>;
  createPaper: (req: ServerRequest, res: Response) => Promise<Response | void>;
  updatePaper: (req: ServerRequest, res: Response) => Promise<Response | void>;
  deletePaper: (req: ServerRequest, res: Response) => Promise<Response | void>;
  getMatrix: (req: ServerRequest, res: Response) => Promise<Response | void>;
  importPapers: (req: ServerRequest, res: Response) => Promise<Response | void>;
  exportPapers: (req: ServerRequest, res: Response) => Promise<Response | void>;
  listChapters: (req: ServerRequest, res: Response) => Promise<Response | void>;
  createChapter: (req: ServerRequest, res: Response) => Promise<Response | void>;
  updateChapter: (req: ServerRequest, res: Response) => Promise<Response | void>;
  deleteChapter: (req: ServerRequest, res: Response) => Promise<Response | void>;
  addComment: (req: ServerRequest, res: Response) => Promise<Response | void>;
  checkOriginality: (req: ServerRequest, res: Response) => Promise<Response | void>;
  formatThesis: (req: ServerRequest, res: Response) => Promise<Response | void>;
  validateIdea: (req: ServerRequest, res: Response) => Promise<Response | void>;
  createBusinessPlan: (req: ServerRequest, res: Response) => Promise<Response | void>;
  matchSchemes: (req: ServerRequest, res: Response) => Promise<Response | void>;
  listSchemes: (req: ServerRequest, res: Response) => Promise<Response | void>;
  lookupCitation: (req: ServerRequest, res: Response) => Promise<Response | void>;
  checkOriginalityExternal: (req: ServerRequest, res: Response) => Promise<Response | void>;
  listBankDprTemplates: (req: ServerRequest, res: Response) => Promise<Response | void>;
  generateBankDpr: (req: ServerRequest, res: Response) => Promise<Response | void>;
  exportFinancialModel: (req: ServerRequest, res: Response) => Promise<Response | void>;
}

function userIdOf(req: ServerRequest): string | null {
  const id = req.user?.id ?? (req.user as { _id?: unknown } | undefined)?._id;
  return typeof id === 'string' && id.trim() ? id : null;
}

function paramId(req: ServerRequest): string {
  const params = req.params as Record<string, string> | undefined;
  return String(params?.id ?? '').trim();
}

function queryString(req: ServerRequest, key: string): string {
  const query = req.query as Record<string, unknown> | undefined;
  const value = query?.[key];
  if (Array.isArray(value)) {
    return String(value[0] ?? '').trim();
  }
  return value == null ? '' : String(value).trim();
}

function parseLimit(req: ServerRequest, fallback = 50): number {
  const raw = Number(queryString(req, 'limit'));
  if (!Number.isFinite(raw) || raw <= 0) {
    return fallback;
  }
  return Math.min(200, Math.trunc(raw));
}

function unauthorized(res: Response): Response {
  return res.status(401).json({ message: 'Unauthorized' });
}

function serverError(res: Response, label: string, error: unknown): Response {
  logger.error(`[IndiaResearch] ${label} error:`, error);
  return res.status(500).json({ message: `Failed to ${label}` });
}

function toPaper(record: IndiaRecordLike): StoredPaper {
  const data = record.data as unknown as Paper;
  return {
    ...normalizePaper(data),
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toChapter(record: IndiaRecordLike): ThesisChapter & {
  id: string;
  createdAt?: string;
  updatedAt?: string;
} {
  const data = record.data as unknown as ThesisChapter;
  return {
    ...normalizeChapter(data, data),
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function bodyOf(req: ServerRequest): Record<string, unknown> {
  return req.body != null && typeof req.body === 'object'
    ? (req.body as Record<string, unknown>)
    : {};
}

function ideaFromBody(body: Record<string, unknown>): string {
  const idea = body.idea;
  if (typeof idea === 'string') {
    return idea.trim();
  }
  if (idea != null && typeof idea === 'object') {
    const record = idea as Record<string, unknown>;
    return String(record.idea ?? record.text ?? record.description ?? record.title ?? '').trim();
  }
  return '';
}

async function bestEffortPersist(
  deps: IndiaResearchHandlerDeps,
  userId: string,
  kind: string,
  data: Record<string, unknown>,
): Promise<string | undefined> {
  try {
    const record = await deps.db.createIndiaRecord(userId, kind, data);
    return record?.id;
  } catch (error) {
    logger.error(`[IndiaResearch] persist ${kind} error:`, error);
    return undefined;
  }
}

export function createIndiaResearchHandlers(deps: IndiaResearchHandlerDeps): IndiaResearchHandlers {
  if (!deps?.db) {
    throw new Error('India research handlers require a db store');
  }
  const citationAdapter = deps.citationAdapter ?? createCitationLookupAdapter({ env: process.env });
  const originalityAdapter =
    deps.originalityAdapter ?? createOriginalityProviderAdapter({ env: process.env });

  async function listPapers(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    try {
      const records = await deps.db.listIndiaRecords(userId, INDIA_RESEARCH_KINDS.paper, {
        limit: parseLimit(req),
      });
      return res.status(200).json({ papers: records.map(toPaper) });
    } catch (error) {
      return serverError(res, 'list papers', error);
    }
  }

  async function createPaper(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const paper = normalizePaper(body as PaperInput);
    if (!paper.title) {
      return res.status(400).json({ message: 'title is required' });
    }
    try {
      const record = await deps.db.createIndiaRecord(userId, INDIA_RESEARCH_KINDS.paper, {
        ...paper,
      });
      return res.status(201).json({ paper: toPaper(record) });
    } catch (error) {
      return serverError(res, 'create paper', error);
    }
  }

  async function updatePaper(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const id = paramId(req);
    try {
      const existing = await deps.db.getIndiaRecord(userId, INDIA_RESEARCH_KINDS.paper, id);
      if (!existing) {
        return res.status(404).json({ message: 'Paper not found' });
      }
      const body = bodyOf(req);
      const current = normalizePaper(existing.data as PaperInput);
      const next = normalizePaperPatch(current, body as PaperInput);
      if (!next.title) {
        return res.status(400).json({ message: 'title is required' });
      }
      const updated = await deps.db.updateIndiaRecord(userId, INDIA_RESEARCH_KINDS.paper, id, {
        ...next,
      });
      if (!updated) {
        return res.status(404).json({ message: 'Paper not found' });
      }
      return res.status(200).json({ paper: toPaper(updated) });
    } catch (error) {
      return serverError(res, 'update paper', error);
    }
  }

  async function deletePaper(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    try {
      const deleted = await deps.db.deleteIndiaRecord(
        userId,
        INDIA_RESEARCH_KINDS.paper,
        paramId(req),
      );
      if (!deleted) {
        return res.status(404).json({ message: 'Paper not found' });
      }
      return res.status(200).json({ ok: true });
    } catch (error) {
      return serverError(res, 'delete paper', error);
    }
  }

  async function getMatrix(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    try {
      const records = await deps.db.listIndiaRecords(userId, INDIA_RESEARCH_KINDS.paper, {
        limit: 200,
      });
      const matrix = buildLiteratureMatrix(records.map(toPaper));
      return res.status(200).json({ matrix });
    } catch (error) {
      return serverError(res, 'build literature matrix', error);
    }
  }

  async function importPapers(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const format = String(body.format ?? '')
      .trim()
      .toLowerCase();
    const content = typeof body.content === 'string' ? body.content : '';
    if (!['bibtex', 'bib', 'ris'].includes(format)) {
      return res.status(400).json({ message: "format must be 'bibtex' or 'ris'" });
    }
    if (!content.trim()) {
      return res.status(400).json({ message: 'content is required' });
    }
    let parsed: Paper[];
    try {
      parsed = parseImport(format, content);
    } catch (error) {
      return res.status(400).json({ message: (error as Error).message });
    }
    if (parsed.length === 0) {
      return res.status(400).json({ message: 'No references found in the supplied content' });
    }
    const capped = parsed.slice(0, 200);
    try {
      const created: StoredPaper[] = [];
      for (const paper of capped) {
        const record = await deps.db.createIndiaRecord(userId, INDIA_RESEARCH_KINDS.paper, {
          ...paper,
        });
        created.push(toPaper(record));
      }
      return res.status(201).json({
        imported: created.length,
        skipped: parsed.length - capped.length,
        papers: created,
      });
    } catch (error) {
      return serverError(res, 'import papers', error);
    }
  }

  async function exportPapersHandler(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const format = queryString(req, 'format').toLowerCase() || 'bibtex';
    if (!['bibtex', 'bib', 'ris', 'csv'].includes(format)) {
      return res.status(400).json({ message: "format must be 'bibtex', 'ris' or 'csv'" });
    }
    try {
      const records = await deps.db.listIndiaRecords(userId, INDIA_RESEARCH_KINDS.paper, {
        limit: 200,
      });
      const papers = records.map(toPaper);
      const content = exportPapers(format, papers);
      return res.status(200).json({ format, count: papers.length, content });
    } catch (error) {
      return serverError(res, 'export papers', error);
    }
  }

  async function listChapters(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    try {
      const records = await deps.db.listIndiaRecords(userId, INDIA_RESEARCH_KINDS.chapter, {
        limit: parseLimit(req),
      });
      const chapters = records
        .map(toChapter)
        .sort((a, b) => a.chapterNo - b.chapterNo || a.title.localeCompare(b.title));
      return res.status(200).json({ chapters });
    } catch (error) {
      return serverError(res, 'list thesis chapters', error);
    }
  }

  async function createChapter(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const chapter = normalizeChapter(body as ChapterInput);
    if (!String(body.title ?? '').trim()) {
      return res.status(400).json({ message: 'title is required' });
    }
    try {
      const record = await deps.db.createIndiaRecord(userId, INDIA_RESEARCH_KINDS.chapter, {
        ...chapter,
      });
      return res.status(201).json({ chapter: toChapter(record) });
    } catch (error) {
      return serverError(res, 'create thesis chapter', error);
    }
  }

  async function updateChapter(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const id = paramId(req);
    try {
      const existing = await deps.db.getIndiaRecord(userId, INDIA_RESEARCH_KINDS.chapter, id);
      if (!existing) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      const current = toChapter(existing);
      const next = normalizeChapterPatch(current, bodyOf(req) as ChapterInput);
      if (!next.title) {
        return res.status(400).json({ message: 'title is required' });
      }
      const updated = await deps.db.updateIndiaRecord(userId, INDIA_RESEARCH_KINDS.chapter, id, {
        ...next,
      });
      if (!updated) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      return res.status(200).json({ chapter: toChapter(updated) });
    } catch (error) {
      return serverError(res, 'update thesis chapter', error);
    }
  }

  async function deleteChapter(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    try {
      const deleted = await deps.db.deleteIndiaRecord(
        userId,
        INDIA_RESEARCH_KINDS.chapter,
        paramId(req),
      );
      if (!deleted) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      return res.status(200).json({ ok: true });
    } catch (error) {
      return serverError(res, 'delete thesis chapter', error);
    }
  }

  async function addComment(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const chapterId = paramId(req);
    const comment = normalizeComment(bodyOf(req) as CommentInput, chapterId);
    if (!comment.text) {
      return res.status(400).json({ message: 'text is required' });
    }
    try {
      const chapter = await deps.db.getIndiaRecord(userId, INDIA_RESEARCH_KINDS.chapter, chapterId);
      if (!chapter) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      const record = await deps.db.createIndiaRecord(userId, INDIA_RESEARCH_KINDS.comment, {
        ...comment,
      });
      return res.status(201).json({
        comment: {
          ...record.data,
          id: record.id,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      return serverError(res, 'add thesis comment', error);
    }
  }

  async function checkOriginalityHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    if (typeof body.text !== 'string' || !body.text.trim()) {
      return res.status(400).json({ message: 'text is required' });
    }
    return res.status(200).json(checkOriginality(body.text));
  }

  async function formatThesisHandler(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    if (typeof body.text !== 'string' || !body.text.trim()) {
      return res.status(400).json({ message: 'text is required' });
    }
    return res.status(200).json(formatThesis(body));
  }

  async function validateIdeaHandler(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const idea = ideaFromBody(body);
    if (!idea) {
      return res.status(400).json({ message: 'idea is required' });
    }
    const input: IdeaValidationInput = {
      idea: body.idea,
      market: body.market,
      currency: body.currency,
      team: body.team,
      founder: body.founder,
    };
    const result = validateIdea(input);
    let aiNarrative: string | undefined;
    if (deps.llm) {
      try {
        const prompt =
          `You are an India startup advisor. In 3 concise sentences, give a neutral second opinion on this business idea: "${idea}". ` +
          `Sector: ${result.sector.label}. Deterministic score: ${result.scorecard.total}/100 (${result.recommendation.verdict}). ` +
          `Do not invent market numbers or scheme eligibility.`;
        const text = await deps.llm.complete(prompt);
        if (typeof text === 'string' && text.trim()) {
          aiNarrative = text.trim();
        }
      } catch (error) {
        logger.warn(
          '[IndiaResearch] optional LLM validation failed, using deterministic result:',
          error,
        );
      }
    }
    const recordId = await bestEffortPersist(deps, userId, INDIA_RESEARCH_KINDS.validation, {
      input: { idea, market: body.market ?? null, currency: body.currency ?? 'INR' },
      result,
    });
    return res.status(200).json({
      ...result,
      ...(aiNarrative ? { aiNarrative } : {}),
      ...(recordId ? { recordId } : {}),
    });
  }

  async function createBusinessPlanHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const idea = ideaFromBody(body);
    if (!idea) {
      return res.status(400).json({ message: 'idea is required' });
    }
    const result = generateBusinessPlan({ ...(body as BusinessPlanInput), idea });
    const recordId = await bestEffortPersist(deps, userId, INDIA_RESEARCH_KINDS.businessPlan, {
      title: result.title,
      idea,
      includeFinancials: body.includeFinancials !== false,
      result,
    });
    return res.status(200).json({ ...result, ...(recordId ? { recordId } : {}) });
  }

  async function matchSchemesHandler(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    if (body.profile == null || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
      return res.status(400).json({ message: 'profile object is required' });
    }
    const result: SchemeMatchResult = matchSchemes(body.profile);
    const recordId = await bestEffortPersist(deps, userId, INDIA_RESEARCH_KINDS.schemeMatch, {
      profile: result.profile,
      summary: result.summary,
      result,
    });
    return res.status(200).json({ ...result, ...(recordId ? { recordId } : {}) });
  }

  async function listSchemes(req: ServerRequest, res: Response): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const schemes = getSchemeCatalog();
    return res.status(200).json({ schemes, count: schemes.length });
  }

  async function lookupCitationHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    if (typeof body.doi !== 'string' || !body.doi.trim()) {
      return res.status(400).json({ message: 'doi is required' });
    }
    const result = await citationAdapter.lookup(body.doi);
    return res.status(200).json(result);
  }

  async function checkOriginalityExternalHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    if (typeof body.text !== 'string' || !body.text.trim()) {
      return res.status(400).json({ message: 'text is required' });
    }
    const heuristic = checkOriginality(body.text);
    const external = await originalityAdapter.check(body.text);
    return res.status(200).json({ heuristic, external });
  }

  async function listBankDprTemplatesHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const templates = listBankDprTemplates();
    return res.status(200).json({ templates, count: templates.length });
  }

  async function generateBankDprHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    const idea = ideaFromBody(body);
    if (!idea) {
      return res.status(400).json({ message: 'idea is required' });
    }
    const result = generateBankDpr({ ...(body as BankDprInput), idea });
    const recordId = await bestEffortPersist(deps, userId, INDIA_RESEARCH_KINDS.bankDpr, {
      title: result.title,
      bank: result.bank,
      templateId: result.templateId,
      idea,
      result,
    });
    return res.status(200).json({ ...result, ...(recordId ? { recordId } : {}) });
  }

  async function exportFinancialModelHandler(
    req: ServerRequest,
    res: Response,
  ): Promise<Response | void> {
    const userId = userIdOf(req);
    if (!userId) {
      return unauthorized(res);
    }
    const body = bodyOf(req);
    try {
      const financials =
        body.financials && typeof body.financials === 'object'
          ? (body.financials as FinancialResult)
          : computeFinancials(body);
      const exported = exportFinancialModel({
        financials,
        format: body.format,
        loan: {
          loanAmountInr: body.loanAmountInr,
          interestRatePct: body.interestRatePct,
          annualInterestRatePct: body.annualInterestRatePct,
          tenureMonths: body.tenureMonths,
          moratoriumMonths: body.moratoriumMonths,
        },
      });
      return res.status(200).json(exported);
    } catch (error) {
      return res.status(400).json({ message: (error as Error).message });
    }
  }

  return {
    listPapers,
    createPaper,
    updatePaper,
    deletePaper,
    getMatrix,
    importPapers,
    exportPapers: exportPapersHandler,
    listChapters,
    createChapter,
    updateChapter,
    deleteChapter,
    addComment,
    checkOriginality: checkOriginalityHandler,
    formatThesis: formatThesisHandler,
    validateIdea: validateIdeaHandler,
    createBusinessPlan: createBusinessPlanHandler,
    matchSchemes: matchSchemesHandler,
    listSchemes,
    lookupCitation: lookupCitationHandler,
    checkOriginalityExternal: checkOriginalityExternalHandler,
    listBankDprTemplates: listBankDprTemplatesHandler,
    generateBankDpr: generateBankDprHandler,
    exportFinancialModel: exportFinancialModelHandler,
  };
}

export { computeFinancials };
