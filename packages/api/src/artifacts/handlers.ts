import { logger } from '@librechat/data-schemas';
import type {
  ArtifactMethods,
  ArtifactType,
  ArtifactVersionMethods,
  IArtifact,
  IArtifactVersion,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';

export const ARTIFACT_TYPES: readonly ArtifactType[] = [
  'code',
  'document',
  'html',
  'image',
  'data',
  'other',
];
export const ARTIFACT_EXPORT_FORMATS = ['md', 'json', 'txt', 'html'] as const;
export type ArtifactExportFormat = (typeof ARTIFACT_EXPORT_FORMATS)[number];

/** Hard cap on one revision's content, in characters. */
export const ARTIFACT_MAX_CONTENT_LENGTH = 1_000_000;
export const ARTIFACT_MAX_LANGUAGE_LENGTH = 100;
export const ARTIFACT_MAX_CONVERSATION_ID_LENGTH = 200;

export interface ArtifactHandlerDeps
  extends Pick<
      ArtifactMethods,
      | 'createArtifact'
      | 'getArtifact'
      | 'listArtifactsForUser'
      | 'updateArtifact'
      | 'deleteArtifact'
    >,
    Pick<
      ArtifactVersionMethods,
      | 'createArtifactVersion'
      | 'getArtifactVersion'
      | 'getLatestArtifactVersion'
      | 'listArtifactVersions'
      | 'deleteArtifactVersion'
    > {}

export interface ArtifactHandlers {
  listArtifacts: (req: ServerRequest, res: Response) => Promise<Response>;
  createArtifact: (req: ServerRequest, res: Response) => Promise<Response>;
  getArtifact: (req: ServerRequest, res: Response) => Promise<Response>;
  updateArtifact: (req: ServerRequest, res: Response) => Promise<Response>;
  deleteArtifact: (req: ServerRequest, res: Response) => Promise<Response>;
  listVersions: (req: ServerRequest, res: Response) => Promise<Response>;
  createVersion: (req: ServerRequest, res: Response) => Promise<Response>;
  getVersion: (req: ServerRequest, res: Response) => Promise<Response>;
  restoreVersion: (req: ServerRequest, res: Response) => Promise<Response>;
  deleteVersion: (req: ServerRequest, res: Response) => Promise<Response>;
  compareVersions: (req: ServerRequest, res: Response) => Promise<Response>;
  exportArtifact: (req: ServerRequest, res: Response) => Promise<Response>;
}

export interface CanvasDocumentShape {
  id?: string;
  title: string;
  blocks: Array<{ id: string; kind: string; text: string }>;
  updatedAt?: string;
}

export interface ArtifactCompareChange {
  kind: 'added' | 'removed' | 'changed';
  blockId?: string;
  text: string;
  previousText?: string;
}

export interface ArtifactCompareResult {
  format: 'canvas' | 'text';
  summary: { added: number; removed: number; changed: number; unchanged: number };
  changes: ArtifactCompareChange[];
  titleChanged?: boolean;
  titleFrom?: string;
  titleTo?: string;
}

function param(req: ServerRequest, key: string): string {
  const params = req.params as Record<string, string | undefined> | undefined;
  return String(params?.[key] ?? '');
}

function userIdOf(req: ServerRequest): string {
  return req.user?.id ?? '';
}

function queryValue(req: ServerRequest, key: string): string | undefined {
  const query = req.query as Record<string, unknown> | undefined;
  const raw = query?.[key];
  return typeof raw === 'string' ? raw : undefined;
}

function artifactSummary(artifact: IArtifact) {
  return {
    id: String(artifact._id),
    title: artifact.title,
    type: artifact.type,
    conversationId: artifact.conversationId ?? null,
    currentVersion: artifact.currentVersion,
    metadata: artifact.metadata ?? null,
    createdAt: artifact.createdAt ?? null,
    updatedAt: artifact.updatedAt ?? null,
  };
}

function versionSummary(version: IArtifactVersion) {
  return {
    version: version.version,
    language: version.language ?? null,
    createdBy: String(version.createdBy),
    createdAt: version.createdAt ?? null,
    size: version.content.length,
  };
}

function versionDetail(version: IArtifactVersion) {
  return {
    id: String(version._id),
    artifactId: String(version.artifactId),
    version: version.version,
    content: version.content,
    language: version.language ?? null,
    createdBy: String(version.createdBy),
    createdAt: version.createdAt ?? null,
  };
}

/** Recognises the JSON Canvas documents the client serializes into a revision. */
export function parseCanvasDocument(content: string): CanvasDocumentShape | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const candidate = parsed as {
    title?: unknown;
    blocks?: unknown;
    id?: unknown;
    updatedAt?: unknown;
  };
  if (!Array.isArray(candidate.blocks)) {
    return null;
  }
  const blocks: CanvasDocumentShape['blocks'] = [];
  for (const block of candidate.blocks) {
    if (
      block == null ||
      typeof block !== 'object' ||
      typeof (block as { id?: unknown }).id !== 'string' ||
      typeof (block as { kind?: unknown }).kind !== 'string' ||
      typeof (block as { text?: unknown }).text !== 'string'
    ) {
      return null;
    }
    const typed = block as { id: string; kind: string; text: string };
    blocks.push({ id: typed.id, kind: typed.kind, text: typed.text });
  }
  return {
    ...(typeof candidate.id === 'string' ? { id: candidate.id } : {}),
    title: typeof candidate.title === 'string' ? candidate.title : '',
    blocks,
    ...(typeof candidate.updatedAt === 'string' ? { updatedAt: candidate.updatedAt } : {}),
  };
}

function canvasDocumentToMarkdown(document: CanvasDocumentShape): string {
  const lines: string[] = [];
  if (document.title.trim().length > 0) {
    lines.push(`# ${document.title.trim()}`, '');
  }
  for (const block of document.blocks) {
    if (block.kind === 'heading') {
      lines.push(`## ${block.text}`, '');
    } else if (block.kind === 'quote') {
      lines.push(
        block.text
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n'),
        '',
      );
    } else if (block.kind === 'code') {
      lines.push('```', block.text, '```', '');
    } else {
      lines.push(block.text, '');
    }
  }
  return lines.join('\n').trimEnd();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function canvasDocumentToHtml(document: CanvasDocumentShape): string {
  const body: string[] = [];
  if (document.title.trim().length > 0) {
    body.push(`<h1>${escapeHtml(document.title.trim())}</h1>`);
  }
  for (const block of document.blocks) {
    if (block.kind === 'heading') {
      body.push(`<h2>${escapeHtml(block.text)}</h2>`);
    } else if (block.kind === 'quote') {
      body.push(`<blockquote>${escapeHtml(block.text)}</blockquote>`);
    } else if (block.kind === 'code') {
      body.push(`<pre><code>${escapeHtml(block.text)}</code></pre>`);
    } else {
      body.push(`<p>${escapeHtml(block.text)}</p>`);
    }
  }
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8">',
    `<title>${escapeHtml(document.title.trim() || 'Canvas')}</title>`,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
  ].join('\n');
}

function canvasDocumentToText(document: CanvasDocumentShape): string {
  return [document.title, ...document.blocks.map((block) => block.text)]
    .filter((line) => line.trim().length > 0)
    .join('\n\n');
}

function renderExport(title: string, content: string, format: ArtifactExportFormat): string {
  const canvas = parseCanvasDocument(content);
  if (format === 'json') {
    return canvas ? JSON.stringify(canvas, null, 2) : content;
  }
  if (format === 'md') {
    if (canvas) {
      return canvasDocumentToMarkdown(canvas);
    }
    return content;
  }
  if (format === 'txt') {
    return canvas ? canvasDocumentToText(canvas) : content;
  }
  if (canvas) {
    return canvasDocumentToHtml(canvas);
  }
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    '</head>',
    '<body>',
    `<pre>${escapeHtml(content)}</pre>`,
    '</body>',
    '</html>',
  ].join('\n');
}

function exportExtension(format: ArtifactExportFormat): string {
  return format === 'md' ? 'md' : format;
}

function exportContentType(format: ArtifactExportFormat): string {
  if (format === 'json') {
    return 'application/json; charset=utf-8';
  }
  if (format === 'html') {
    return 'text/html; charset=utf-8';
  }
  if (format === 'md') {
    return 'text/markdown; charset=utf-8';
  }
  return 'text/plain; charset=utf-8';
}

export function artifactExportFilename(title: string, format: ArtifactExportFormat): string {
  const base = title
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'artifact'}.${exportExtension(format)}`;
}

function canvasDiff(
  before: CanvasDocumentShape,
  after: CanvasDocumentShape,
): ArtifactCompareResult {
  const beforeById = new Map(before.blocks.map((block) => [block.id, block]));
  const afterById = new Map(after.blocks.map((block) => [block.id, block]));
  const changes: ArtifactCompareChange[] = [];
  let added = 0;
  let removed = 0;
  let changed = 0;
  let unchanged = 0;
  for (const block of after.blocks) {
    const previous = beforeById.get(block.id);
    if (!previous) {
      added += 1;
      changes.push({ kind: 'added', blockId: block.id, text: block.text });
    } else if (previous.text !== block.text || previous.kind !== block.kind) {
      changed += 1;
      changes.push({
        kind: 'changed',
        blockId: block.id,
        text: block.text,
        previousText: previous.text,
      });
    } else {
      unchanged += 1;
    }
  }
  for (const block of before.blocks) {
    if (!afterById.has(block.id)) {
      removed += 1;
      changes.push({ kind: 'removed', blockId: block.id, text: block.text });
    }
  }
  return {
    format: 'canvas',
    summary: { added, removed, changed, unchanged },
    changes,
    titleChanged: before.title !== after.title,
    titleFrom: before.title,
    titleTo: after.title,
  };
}

function textDiff(before: string, after: string): ArtifactCompareResult {
  const a = before.length === 0 ? [] : before.split('\n');
  const b = after.length === 0 ? [] : after.split('\n');
  const changes: ArtifactCompareChange[] = [];
  let unchanged = 0;

  if (a.length * b.length > 250_000) {
    // Large revisions: compare line multisets instead of an O(n*m) table.
    const counts = new Map<string, number>();
    for (const line of a) {
      counts.set(line, (counts.get(line) ?? 0) + 1);
    }
    for (const line of b) {
      const count = counts.get(line) ?? 0;
      if (count > 0) {
        counts.set(line, count - 1);
        unchanged += 1;
      } else {
        changes.push({ kind: 'added', text: line });
      }
    }
    const consumed = new Map<string, number>();
    for (const line of b) {
      consumed.set(line, (consumed.get(line) ?? 0) + 1);
    }
    for (const line of a) {
      const count = consumed.get(line) ?? 0;
      if (count > 0) {
        consumed.set(line, count - 1);
      } else {
        changes.push({ kind: 'removed', text: line });
      }
    }
  } else {
    const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
      new Array<number>(b.length + 1).fill(0),
    );
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        unchanged += 1;
        i += 1;
        j += 1;
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
        changes.push({ kind: 'removed', text: a[i] });
        i += 1;
      } else {
        changes.push({ kind: 'added', text: b[j] });
        j += 1;
      }
    }
    while (i < a.length) {
      changes.push({ kind: 'removed', text: a[i] });
      i += 1;
    }
    while (j < b.length) {
      changes.push({ kind: 'added', text: b[j] });
      j += 1;
    }
  }

  const added = changes.filter((change) => change.kind === 'added').length;
  const removed = changes.filter((change) => change.kind === 'removed').length;
  return {
    format: 'text',
    summary: { added, removed, changed: 0, unchanged },
    changes,
  };
}

/** Block diff for Canvas JSON documents, line diff for everything else. */
export function compareArtifactContent(before: string, after: string): ArtifactCompareResult {
  const beforeCanvas = parseCanvasDocument(before);
  const afterCanvas = parseCanvasDocument(after);
  if (beforeCanvas && afterCanvas) {
    return canvasDiff(beforeCanvas, afterCanvas);
  }
  return textDiff(before, after);
}

function parseVersionNumber(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') {
    return null;
  }
  if (!/^\d+$/.test(raw.trim())) {
    return null;
  }
  const value = Number(raw.trim());
  return Number.isInteger(value) && value >= 1 ? value : null;
}

function parseExpectedVersion(
  value: unknown,
): { ok: true; value?: number } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true };
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return { ok: false, error: 'expectedVersion must be a non-negative integer' };
  }
  return { ok: true, value };
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === 11000 || code === 11001;
}

function parseMetadata(value: unknown): Record<string, unknown> | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function validateContent(
  value: unknown,
): { ok: true; content: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || value.length === 0) {
    return { ok: false, error: 'content is required' };
  }
  if (value.length > ARTIFACT_MAX_CONTENT_LENGTH) {
    return { ok: false, error: `content exceeds ${ARTIFACT_MAX_CONTENT_LENGTH} characters` };
  }
  return { ok: true, content: value };
}

function validateLanguage(
  value: unknown,
): { ok: true; language?: string } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true };
  }
  if (typeof value !== 'string' || value.length > ARTIFACT_MAX_LANGUAGE_LENGTH) {
    return {
      ok: false,
      error: `language must be a string of at most ${ARTIFACT_MAX_LANGUAGE_LENGTH} characters`,
    };
  }
  return { ok: true, language: value };
}

/**
 * Artifact library + revision API: CRUD, append-only versions, restore (appends
 * a copy of an older revision), compare and export. Every handler checks the
 * artifact belongs to the signed-in user before touching its versions.
 */
export function createArtifactHandlers(deps: ArtifactHandlerDeps): ArtifactHandlers {
  /**
   * Serializes revision writes per artifact inside this process, and pairs with
   * `expectedVersion` optimistic checks and the unique (artifactId, version)
   * index so two concurrent saves cannot claim the same revision number.
   */
  const artifactLocks = new Map<string, Promise<unknown>>();

  function withArtifactLock<T>(artifactId: string, task: () => Promise<T>): Promise<T> {
    const previous = artifactLocks.get(artifactId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    artifactLocks.set(artifactId, tail);
    void tail.then(() => {
      if (artifactLocks.get(artifactId) === tail) {
        artifactLocks.delete(artifactId);
      }
    });
    return run;
  }

  async function ownedArtifact(req: ServerRequest, res: Response): Promise<IArtifact | null> {
    const userId = userIdOf(req);
    if (!userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return null;
    }
    try {
      const artifact = await deps.getArtifact(userId, param(req, 'id'));
      if (!artifact) {
        res.status(404).json({ error: 'Artifact not found' });
        return null;
      }
      return artifact;
    } catch (error) {
      logger.error('[Artifacts] Failed to load artifact:', error);
      res.status(500).json({ error: 'Failed to load artifact' });
      return null;
    }
  }

  async function listArtifacts(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const rawLimit = queryValue(req, 'limit');
    const limit = rawLimit != null ? Number(rawLimit) : undefined;
    try {
      const artifacts = await deps.listArtifactsForUser(userId, {
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      return res.json({ artifacts: artifacts.map(artifactSummary) });
    } catch (error) {
      logger.error('[Artifacts] Failed to list artifacts:', error);
      return res.status(500).json({ error: 'Failed to list artifacts' });
    }
  }

  async function createArtifactHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const {
      title,
      type = 'document',
      conversationId,
      metadata,
      content,
      language,
    } = req.body ?? {};
    if (typeof title !== 'string' || title.trim() === '') {
      return res.status(400).json({ error: 'title is required' });
    }
    if (!ARTIFACT_TYPES.includes(type as ArtifactType)) {
      return res.status(400).json({ error: 'unsupported artifact type' });
    }
    if (
      conversationId !== undefined &&
      conversationId !== null &&
      (typeof conversationId !== 'string' ||
        conversationId.length > ARTIFACT_MAX_CONVERSATION_ID_LENGTH)
    ) {
      return res.status(400).json({ error: 'conversationId is invalid' });
    }
    const parsedMetadata = parseMetadata(metadata);
    if (parsedMetadata === null) {
      return res.status(400).json({ error: 'metadata must be an object' });
    }
    const parsedLanguage = validateLanguage(language);
    if (!parsedLanguage.ok) {
      return res.status(400).json({ error: parsedLanguage.error });
    }
    let validatedContent: string | undefined;
    if (content !== undefined && content !== null) {
      const parsedContent = validateContent(content);
      if (!parsedContent.ok) {
        return res.status(400).json({ error: parsedContent.error });
      }
      validatedContent = parsedContent.content;
    }
    try {
      const created = await deps.createArtifact({
        title: title.trim(),
        type: type as ArtifactType,
        user: userId,
        ...(typeof conversationId === 'string' && conversationId !== '' ? { conversationId } : {}),
        ...(parsedMetadata !== undefined ? { metadata: parsedMetadata } : {}),
      });
      if (validatedContent === undefined) {
        return res.status(201).json({ artifact: artifactSummary(created) });
      }
      const version = await deps.createArtifactVersion({
        artifactId: String(created._id),
        createdBy: userId,
        content: validatedContent,
        ...(parsedLanguage.language !== undefined ? { language: parsedLanguage.language } : {}),
      });
      return res.status(201).json({
        artifact: artifactSummary({ ...created, currentVersion: version.version }),
        version: versionDetail(version),
      });
    } catch (error) {
      logger.error('[Artifacts] Failed to create artifact:', error);
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Failed to create artifact',
      });
    }
  }

  async function getArtifactHandler(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    try {
      const latest = await deps.getLatestArtifactVersion(String(artifact._id));
      return res.json({
        artifact: artifactSummary(artifact),
        latestVersion: latest ? versionDetail(latest) : null,
      });
    } catch (error) {
      logger.error('[Artifacts] Failed to load latest version:', error);
      return res.status(500).json({ error: 'Failed to load artifact' });
    }
  }

  async function updateArtifactHandler(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const { title, metadata } = req.body ?? {};
    const patch: { title?: string; metadata?: Record<string, unknown> } = {};
    if (title !== undefined) {
      if (typeof title !== 'string' || title.trim() === '') {
        return res.status(400).json({ error: 'title is required' });
      }
      patch.title = title.trim();
    }
    const parsedMetadata = parseMetadata(metadata);
    if (parsedMetadata === null) {
      return res.status(400).json({ error: 'metadata must be an object' });
    }
    if (parsedMetadata !== undefined) {
      patch.metadata = parsedMetadata;
    }
    if (Object.keys(patch).length === 0) {
      return res.json({ artifact: artifactSummary(artifact) });
    }
    try {
      const updated = await deps.updateArtifact(userIdOf(req), String(artifact._id), patch);
      if (!updated) {
        return res.status(404).json({ error: 'Artifact not found' });
      }
      return res.json({ artifact: artifactSummary(updated) });
    } catch (error) {
      logger.error('[Artifacts] Failed to update artifact:', error);
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Failed to update artifact',
      });
    }
  }

  async function deleteArtifactHandler(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    try {
      const deleted = await deps.deleteArtifact(userIdOf(req), String(artifact._id));
      return res.json({ deleted });
    } catch (error) {
      logger.error('[Artifacts] Failed to delete artifact:', error);
      return res.status(500).json({ error: 'Failed to delete artifact' });
    }
  }

  async function listVersions(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const rawLimit = queryValue(req, 'limit');
    const limit = rawLimit != null ? Number(rawLimit) : undefined;
    try {
      const versions = await deps.listArtifactVersions(String(artifact._id), {
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      return res.json({ versions: versions.map(versionSummary) });
    } catch (error) {
      logger.error('[Artifacts] Failed to list versions:', error);
      return res.status(500).json({ error: 'Failed to list versions' });
    }
  }

  async function createVersion(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const { content, language, expectedVersion } = req.body ?? {};
    const parsedContent = validateContent(content);
    if (!parsedContent.ok) {
      return res.status(400).json({ error: parsedContent.error });
    }
    const parsedLanguage = validateLanguage(language);
    if (!parsedLanguage.ok) {
      return res.status(400).json({ error: parsedLanguage.error });
    }
    const parsedExpected = parseExpectedVersion(expectedVersion);
    if (!parsedExpected.ok) {
      return res.status(400).json({ error: parsedExpected.error });
    }
    const artifactId = String(artifact._id);
    const userId = userIdOf(req);
    try {
      const outcome = await withArtifactLock(artifactId, async () => {
        const fresh = await deps.getArtifact(userId, artifactId);
        if (!fresh) {
          return { kind: 'not_found' as const };
        }
        if (parsedExpected.value !== undefined && fresh.currentVersion !== parsedExpected.value) {
          return { kind: 'conflict' as const, currentVersion: fresh.currentVersion };
        }
        const version = await deps.createArtifactVersion({
          artifactId,
          createdBy: userId,
          content: parsedContent.content,
          ...(parsedLanguage.language !== undefined ? { language: parsedLanguage.language } : {}),
        });
        return { kind: 'ok' as const, version };
      });
      if (outcome.kind === 'not_found') {
        return res.status(404).json({ error: 'Artifact not found' });
      }
      if (outcome.kind === 'conflict') {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'Artifact has a newer revision',
          currentVersion: outcome.currentVersion,
        });
      }
      return res.status(201).json({ version: versionDetail(outcome.version) });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'Artifact has a newer revision',
        });
      }
      logger.error('[Artifacts] Failed to create version:', error);
      return res.status(500).json({ error: 'Failed to create version' });
    }
  }

  async function getVersion(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const version = parseVersionNumber(param(req, 'version'));
    if (version == null) {
      return res.status(400).json({ error: 'version must be a positive integer' });
    }
    try {
      const found = await deps.getArtifactVersion(String(artifact._id), version);
      if (!found) {
        return res.status(404).json({ error: 'Version not found' });
      }
      return res.json({ version: versionDetail(found) });
    } catch (error) {
      logger.error('[Artifacts] Failed to read version:', error);
      return res.status(500).json({ error: 'Failed to read version' });
    }
  }

  async function restoreVersion(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const version = parseVersionNumber(param(req, 'version'));
    if (version == null) {
      return res.status(400).json({ error: 'version must be a positive integer' });
    }
    const parsedExpected = parseExpectedVersion(req.body?.expectedVersion);
    if (!parsedExpected.ok) {
      return res.status(400).json({ error: parsedExpected.error });
    }
    const artifactId = String(artifact._id);
    const userId = userIdOf(req);
    try {
      const outcome = await withArtifactLock(artifactId, async () => {
        const fresh = await deps.getArtifact(userId, artifactId);
        if (!fresh) {
          return { kind: 'not_found' as const };
        }
        if (parsedExpected.value !== undefined && fresh.currentVersion !== parsedExpected.value) {
          return { kind: 'conflict' as const, currentVersion: fresh.currentVersion };
        }
        const target = await deps.getArtifactVersion(artifactId, version);
        if (!target) {
          return { kind: 'version_not_found' as const };
        }
        const restored = await deps.createArtifactVersion({
          artifactId,
          createdBy: userId,
          content: target.content,
          ...(target.language !== undefined ? { language: target.language } : {}),
        });
        return { kind: 'ok' as const, version: restored };
      });
      if (outcome.kind === 'not_found') {
        return res.status(404).json({ error: 'Artifact not found' });
      }
      if (outcome.kind === 'conflict') {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'Artifact has a newer revision',
          currentVersion: outcome.currentVersion,
        });
      }
      if (outcome.kind === 'version_not_found') {
        return res.status(404).json({ error: 'Version not found' });
      }
      return res.status(201).json({
        version: versionDetail(outcome.version),
        restoredFrom: version,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({
          code: 'VERSION_CONFLICT',
          error: 'Artifact has a newer revision',
        });
      }
      logger.error('[Artifacts] Failed to restore version:', error);
      return res.status(500).json({ error: 'Failed to restore version' });
    }
  }

  async function deleteVersion(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const version = parseVersionNumber(param(req, 'version'));
    if (version == null) {
      return res.status(400).json({ error: 'version must be a positive integer' });
    }
    try {
      const artifactId = String(artifact._id);
      const deleted = await withArtifactLock(artifactId, () =>
        deps.deleteArtifactVersion(artifactId, version),
      );
      if (!deleted) {
        return res.status(404).json({ error: 'Version not found' });
      }
      return res.json({ deleted: true, version });
    } catch (error) {
      logger.error('[Artifacts] Failed to delete version:', error);
      return res.status(500).json({ error: 'Failed to delete version' });
    }
  }

  async function compareVersions(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const rawTo = queryValue(req, 'to');
    const rawFrom = queryValue(req, 'from');
    const to = rawTo == null ? artifact.currentVersion : parseVersionNumber(rawTo);
    if (to == null || to < 1) {
      return res.status(400).json({ error: 'to must be a positive integer' });
    }
    const from = rawFrom == null ? Math.max(1, to - 1) : parseVersionNumber(rawFrom);
    if (from == null) {
      return res.status(400).json({ error: 'from must be a positive integer' });
    }
    try {
      const [before, after] = await Promise.all([
        deps.getArtifactVersion(String(artifact._id), from),
        deps.getArtifactVersion(String(artifact._id), to),
      ]);
      if (!before || !after) {
        return res.status(404).json({ error: 'Version not found' });
      }
      const diff = compareArtifactContent(before.content, after.content);
      return res.json({
        from: {
          version: before.version,
          language: before.language ?? null,
          createdAt: before.createdAt ?? null,
        },
        to: {
          version: after.version,
          language: after.language ?? null,
          createdAt: after.createdAt ?? null,
        },
        ...diff,
      });
    } catch (error) {
      logger.error('[Artifacts] Failed to compare versions:', error);
      return res.status(500).json({ error: 'Failed to compare versions' });
    }
  }

  async function exportArtifact(req: ServerRequest, res: Response): Promise<Response> {
    const artifact = await ownedArtifact(req, res);
    if (!artifact) {
      return res;
    }
    const rawFormat = (queryValue(req, 'format') ?? 'md').toLowerCase();
    if (!ARTIFACT_EXPORT_FORMATS.includes(rawFormat as ArtifactExportFormat)) {
      return res.status(400).json({
        error: `format must be one of ${ARTIFACT_EXPORT_FORMATS.join(', ')}`,
      });
    }
    const format = rawFormat as ArtifactExportFormat;
    const rawVersion = queryValue(req, 'version');
    let version: number;
    if (rawVersion == null) {
      if (artifact.currentVersion < 1) {
        return res.status(404).json({ error: 'Version not found' });
      }
      version = artifact.currentVersion;
    } else {
      const parsed = parseVersionNumber(rawVersion);
      if (parsed == null) {
        return res.status(400).json({ error: 'version must be a positive integer' });
      }
      version = parsed;
    }
    try {
      const found = await deps.getArtifactVersion(String(artifact._id), version);
      if (!found) {
        return res.status(404).json({ error: 'Version not found' });
      }
      const body = renderExport(artifact.title, found.content, format);
      res.setHeader('Content-Type', exportContentType(format));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${artifactExportFilename(artifact.title, format)}"`,
      );
      return res.send(body);
    } catch (error) {
      logger.error('[Artifacts] Failed to export artifact:', error);
      return res.status(500).json({ error: 'Failed to export artifact' });
    }
  }

  return {
    listArtifacts,
    createArtifact: createArtifactHandler,
    getArtifact: getArtifactHandler,
    updateArtifact: updateArtifactHandler,
    deleteArtifact: deleteArtifactHandler,
    listVersions,
    createVersion,
    getVersion,
    restoreVersion,
    deleteVersion,
    compareVersions,
    exportArtifact,
  };
}
