import type { EnvLike } from './types';
import { countRedactions, redactPII } from './trust';
import { stableHash } from './messaging';

export type DocumentType =
  | 'marksheet'
  | 'invoice'
  | 'receipt'
  | 'prescription'
  | 'lab_report'
  | 'notes'
  | 'aadhaar'
  | 'pan'
  | 'other';

export type DocumentAction = 'study' | 'expense' | 'task' | 'invoice';

export interface ExtractedMarks {
  subject?: string;
  obtained: number;
  max?: number;
}

export interface ExtractedFields {
  dates: string[];
  amounts: number[];
  totalAmount: number | null;
  gstin: string | null;
  invoiceNo: string | null;
  rollNo: string | null;
  marks: ExtractedMarks[];
  name: string | null;
}

export interface ExtractedTable {
  rows: string[][];
}

export interface OcrResult {
  text: string;
  provider: string;
  mode: 'text' | 'live' | 'mock' | 'unconfigured';
  configured: boolean;
  confidence: number;
  error?: string;
}

export interface ProcessedDocumentData {
  type: DocumentType;
  title: string;
  text: string;
  fields: ExtractedFields;
  tables: ExtractedTable[];
  piiRedacted: boolean;
  confidence: number;
  fileName: string | null;
  language: string | null;
  provider: string;
  mode: OcrResult['mode'];
  configured: boolean;
  createdAt: string;
  ocrError?: string;
}

export interface WireDocument {
  id: string;
  type: DocumentType;
  title: string;
  text: string;
  fields: ExtractedFields;
  tables: ExtractedTable[];
  piiRedacted: boolean;
  confidence: number;
  createdAt: string;
  updatedAt?: string;
  fileName?: string | null;
  language?: string | null;
  provider?: string;
  mode?: OcrResult['mode'];
  configured?: boolean;
}

const TYPE_LABELS: Record<DocumentType, string> = {
  marksheet: 'Marksheet',
  invoice: 'Invoice',
  receipt: 'Receipt',
  prescription: 'Prescription',
  lab_report: 'Lab report',
  notes: 'Notes',
  aadhaar: 'Aadhaar',
  pan: 'PAN card',
  other: 'Document',
};

const TYPE_RULES: Array<{ type: DocumentType; patterns: RegExp[] }> = [
  {
    type: 'aadhaar',
    patterns: [/aadhaar/i, /aadhar/i, /uidai/i, /आधार/, /government of india/i],
  },
  {
    type: 'pan',
    patterns: [/permanent account number/i, /pan\s*card/i, /income tax department/i],
  },
  {
    type: 'marksheet',
    patterns: [
      /marksheet/i,
      /mark\s*sheet/i,
      /marks obtained/i,
      /roll\s*(?:no|number)/i,
      /board of (?:secondary|higher)/i,
      /percentage/i,
      /grade\s*card/i,
    ],
  },
  {
    type: 'invoice',
    patterns: [
      /tax invoice/i,
      /gstin/i,
      /invoice\s*(?:no|number|#)/i,
      /bill\s*to/i,
      /hsn\s*\/?\s*sac/i,
      /invoice/i,
    ],
  },
  {
    type: 'receipt',
    patterns: [/receipt/i, /cash memo/i, /payment received/i, /paid\s*:/i],
  },
  {
    type: 'prescription',
    patterns: [
      /prescription/i,
      /\brx\b/i,
      /dosage/i,
      /tablet/i,
      /capsule/i,
      /dr\.?\s+[a-z]/i,
      /clinic/i,
    ],
  },
  {
    type: 'lab_report',
    patterns: [
      /lab\s*report/i,
      /laboratory/i,
      /ha?emoglobin/i,
      /blood\s*(?:test|sugar)/i,
      /reference\s*range/i,
      /pathology/i,
      /diagnostics?/i,
      /patient\s*name/i,
    ],
  },
  {
    type: 'notes',
    patterns: [/notes/i, /lecture/i, /chapter/i, /summary/i, /class\s*\d/i, /assignment/i],
  },
];

export function classifyDocument(text: string, fileName = ''): DocumentType {
  const haystack = `${text ?? ''}\n${fileName ?? ''}`;
  if (!haystack.trim()) {
    return 'other';
  }
  if (
    /\b[A-Z]{5}\d{4}[A-Z]\b/.test(haystack) &&
    /(pan|income tax|permanent account)/i.test(haystack)
  ) {
    return 'pan';
  }
  if (
    /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/.test(haystack) &&
    /(aadhaar|aadhar|uidai|आधार)/i.test(haystack)
  ) {
    return 'aadhaar';
  }
  let best: DocumentType = 'other';
  let bestScore = 0;
  for (const rule of TYPE_RULES) {
    let score = 0;
    for (const pattern of rule.patterns) {
      if (pattern.test(haystack)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = rule.type;
    }
  }
  return bestScore > 0 ? best : 'other';
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) {
    return null;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

const DATE_PATTERNS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g,
  /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+\d{2,4}\b/gi,
];

export function extractFields(text: string): ExtractedFields {
  const input = String(text ?? '');
  const dates: string[] = [];
  for (const pattern of DATE_PATTERNS) {
    const matches = input.match(pattern) ?? [];
    for (const match of matches) {
      const trimmed = match.trim();
      if (trimmed && !dates.includes(trimmed)) {
        dates.push(trimmed);
      }
    }
  }

  const amounts: number[] = [];
  const amountRe = /(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/gi;
  let amountMatch: RegExpExecArray | null;
  while ((amountMatch = amountRe.exec(input)) !== null) {
    const value = parseAmount(amountMatch[1]);
    if (value != null && !amounts.includes(value)) {
      amounts.push(value);
    }
  }

  let totalAmount: number | null = null;
  const totalRe =
    /\b(?:grand\s+)?total(?:\s*amount|\s*due|\s*payable)?\s*[:\-]?\s*(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i;
  const totalMatch = totalRe.exec(input);
  if (totalMatch) {
    totalAmount = parseAmount(totalMatch[1]);
  }
  if (totalAmount != null && !amounts.includes(totalAmount)) {
    amounts.push(totalAmount);
  }
  if (totalAmount == null && amounts.length > 0) {
    totalAmount = Math.max(...amounts);
  }

  const upper = input.toUpperCase();
  const gstinMatch = /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/.exec(upper);
  const invoiceMatch =
    /(?:invoice|inv|bill)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]{1,24})/i.exec(
      input,
    );
  const rollMatch =
    /(?:roll|enrol(?:l)?ment|registration)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]{1,20})/i.exec(
      input,
    );
  const nameMatch =
    /(?:student\s+name|customer\s+name|patient\s+name|name)\s*[:\-]\s*([A-Za-z][A-Za-z .]{1,60})/i.exec(
      input,
    );

  const marks: ExtractedMarks[] = [];
  const rowRe =
    /^([A-Za-z][A-Za-z .&()-]{2,30}?)\s*[:\-|]?\s+(\d{1,3})(?:\s*\/\s*(\d{2,4}))?\s*$/gm;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(input)) !== null) {
    if (marks.length >= 50) {
      break;
    }
    const subject = rowMatch[1].trim();
    const obtained = Number.parseInt(rowMatch[2], 10);
    const max = rowMatch[3] ? Number.parseInt(rowMatch[3], 10) : undefined;
    if (Number.isFinite(obtained)) {
      marks.push({
        subject,
        obtained,
        ...(max != null && Number.isFinite(max) ? { max } : {}),
      });
    }
  }
  if (marks.length === 0) {
    const totalMarksMatch =
      /(?:total\s+)?marks?\s*(?:obtained)?\s*[:\-]?\s*(\d{1,3})(?:\s*\/\s*(\d{2,4}))?/i.exec(input);
    if (totalMarksMatch) {
      const obtained = Number.parseInt(totalMarksMatch[1], 10);
      const max = totalMarksMatch[2] ? Number.parseInt(totalMarksMatch[2], 10) : undefined;
      if (Number.isFinite(obtained)) {
        marks.push({
          obtained,
          ...(max != null && Number.isFinite(max) ? { max } : {}),
        });
      }
    }
  }

  return {
    dates,
    amounts,
    totalAmount,
    gstin: gstinMatch ? gstinMatch[0] : null,
    invoiceNo: invoiceMatch ? invoiceMatch[1] : null,
    rollNo: rollMatch ? rollMatch[1] : null,
    marks,
    name: nameMatch ? nameMatch[1].trim() : null,
  };
}

export function extractTables(text: string): ExtractedTable[] {
  const lines = String(text ?? '').split(/\r?\n/);
  const tables: ExtractedTable[] = [];
  let current: string[][] = [];
  const flush = () => {
    if (current.length > 0) {
      tables.push({ rows: current });
      current = [];
    }
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.includes('|')) {
      if (/^[|\s:\-]+$/.test(line)) {
        continue;
      }
      let cells = line.split('|').map((cell) => cell.trim());
      if (cells.length > 1 && cells[0] === '') {
        cells = cells.slice(1);
      }
      if (cells.length > 1 && cells[cells.length - 1] === '') {
        cells = cells.slice(0, -1);
      }
      if (cells.length > 1) {
        current.push(cells);
        continue;
      }
    }
    if (line.includes('\t')) {
      const cells = line.split('\t').map((cell) => cell.trim());
      if (cells.length > 1) {
        current.push(cells);
        continue;
      }
    }
    flush();
  }
  flush();
  return tables;
}

export interface OcrInput {
  text?: string;
  imageBase64?: string;
  imageUrl?: string;
  fileName?: string;
  language?: string;
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export async function runOcr(
  input: OcrInput,
  env: EnvLike,
  fetchImpl?: typeof fetch,
): Promise<OcrResult> {
  const text = nonEmpty(input.text);
  if (text) {
    return { text, provider: 'text', mode: 'text', configured: false, confidence: 0.99 };
  }
  const imageBase64 = nonEmpty(input.imageBase64);
  const imageUrl = nonEmpty(input.imageUrl);
  if (!imageBase64 && !imageUrl) {
    throw new Error('text or image is required');
  }
  const nodeEnv = env.NODE_ENV ?? 'development';
  const ocrUrl = nonEmpty(env.OCR_API_URL);
  const ocrKey = nonEmpty(env.OCR_API_KEY);
  const configured = Boolean(ocrUrl && ocrKey);
  const provider = nonEmpty(env.OCR_PROVIDER) ?? 'generic';
  const doFetch = fetchImpl ?? globalThis.fetch;

  if (configured && typeof doFetch === 'function') {
    try {
      const response = await doFetch(ocrUrl as string, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ocrKey}`,
        },
        body: JSON.stringify({
          provider,
          imageBase64: imageBase64 ?? null,
          imageUrl: imageUrl ?? null,
          language: input.language ?? null,
          fileName: input.fileName ?? null,
        }),
      });
      if (!response.ok) {
        throw new Error(`OCR provider returned ${response.status}`);
      }
      const payload = (await response.json()) as Record<string, unknown>;
      const nested =
        payload.result != null && typeof payload.result === 'object'
          ? (payload.result as Record<string, unknown>)
          : payload.data != null && typeof payload.data === 'object'
            ? (payload.data as Record<string, unknown>)
            : payload;
      const extracted =
        nonEmpty(nested.text) ??
        nonEmpty(payload.fullText) ??
        nonEmpty((payload.data as Record<string, unknown> | undefined)?.text);
      if (!extracted) {
        throw new Error('OCR provider returned no text');
      }
      const confidenceRaw = Number(nested.confidence ?? payload.confidence);
      const confidence =
        Number.isFinite(confidenceRaw) && confidenceRaw > 0
          ? Math.min(1, confidenceRaw > 1 ? confidenceRaw / 100 : confidenceRaw)
          : 0.8;
      return { text: extracted, provider, mode: 'live', configured: true, confidence };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'OCR provider failed';
      if (nodeEnv === 'production') {
        return {
          text: '',
          provider,
          mode: 'unconfigured',
          configured: true,
          confidence: 0,
          error: message,
        };
      }
      return mockOcr(input, message);
    }
  }

  if (nodeEnv === 'production') {
    return {
      text: '',
      provider: 'unconfigured',
      mode: 'unconfigured',
      configured: false,
      confidence: 0,
      error: 'OCR provider is not configured',
    };
  }
  return mockOcr(input);
}

function mockOcr(input: OcrInput, error?: string): OcrResult {
  const label = nonEmpty(input.fileName) ?? 'image';
  const digest = stableHash(nonEmpty(input.imageBase64) ?? nonEmpty(input.imageUrl) ?? label).slice(
    0,
    8,
  );
  return {
    text: `Mock OCR for ${label} (${digest}). Configure OCR_API_URL and OCR_API_KEY for live extraction.`,
    provider: 'mock',
    mode: 'mock',
    configured: false,
    confidence: 0.2,
    ...(error ? { error } : {}),
  };
}

export async function processDocument(params: {
  input: OcrInput;
  env: EnvLike;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): Promise<ProcessedDocumentData> {
  const { input, env, fetchImpl } = params;
  const now = params.now ?? (() => new Date());
  const ocr = await runOcr(input, env, fetchImpl);
  const rawText = ocr.text;
  const type = classifyDocument(rawText, input.fileName);
  const fields = extractFields(rawText);
  const tables = extractTables(rawText);
  const redacted = redactPII(rawText);
  const piiRedacted = countRedactions(redacted.redactions) > 0;
  const title = nonEmpty(input.fileName) ?? `${TYPE_LABELS[type]} ${fields.dates[0] ?? ''}`.trim();
  return {
    type,
    title,
    text: redacted.text,
    fields,
    tables,
    piiRedacted,
    confidence: ocr.confidence,
    fileName: nonEmpty(input.fileName) ?? null,
    language: nonEmpty(input.language) ?? null,
    provider: ocr.provider,
    mode: ocr.mode,
    configured: ocr.configured,
    createdAt: now().toISOString(),
    ...(ocr.error ? { ocrError: ocr.error } : {}),
  };
}

export function buildDocumentAction(
  document: WireDocument,
  action: DocumentAction,
): Record<string, unknown> {
  const fields = document.fields;
  switch (action) {
    case 'study':
      return {
        action,
        studySet: {
          title: document.title,
          topic: document.type,
          sourceType: 'notes',
          sourceText: document.text,
          keyPoints: fields.marks.length,
          suggestedQuestions: document.text
            .split(/(?<=[.!?])\s+/)
            .map((line) => line.trim())
            .filter((line) => line.length > 20)
            .slice(0, 3),
        },
      };
    case 'expense':
      return {
        action,
        expense: {
          amount: fields.totalAmount ?? fields.amounts[0] ?? 0,
          category: document.type === 'invoice' ? 'supplies' : document.type,
          vendor: fields.name,
          date: fields.dates[0] ?? null,
          note: document.title,
          sourceDocumentId: document.id,
        },
      };
    case 'task':
      return {
        action,
        task: {
          title: `Review ${document.type.replace('_', ' ')}: ${document.title}`,
          notes: document.text.slice(0, 500),
          dueAt: null,
          priority: 'medium',
          sourceDocumentId: document.id,
        },
      };
    case 'invoice':
      return {
        action,
        invoice: {
          invoiceNo: fields.invoiceNo,
          gstin: fields.gstin,
          amount: fields.totalAmount ?? 0,
          date: fields.dates[0] ?? null,
          customer: fields.name,
          items: document.tables,
          sourceDocumentId: document.id,
        },
      };
    default:
      throw new Error(`Unsupported action: ${String(action)}`);
  }
}
