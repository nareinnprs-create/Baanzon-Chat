import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  OfficeAssistRequest,
  OfficeAssistResponse,
  OfficeContent,
  OfficeDocument,
  OfficeDocumentKind,
  OfficeDocumentSummary,
  OfficeExportFormat,
} from './types';
import {
  normalizeContentForKind,
  normalizeOfficeDocument,
  normalizeSummary,
  toRecord,
} from './model';

export interface OfficeApi {
  listDocuments(kind?: OfficeDocumentKind): Promise<OfficeDocumentSummary[]>;
  getDocument(id: string): Promise<OfficeDocument>;
  createDocument(input: {
    kind: OfficeDocumentKind;
    title: string;
    content?: OfficeContent;
  }): Promise<OfficeDocument>;
  updateDocument(
    id: string,
    patch: { title?: string; content?: OfficeContent; baseUpdatedAt?: string },
  ): Promise<OfficeDocument>;
  deleteDocument(id: string): Promise<boolean>;
  duplicateDocument(id: string, title?: string): Promise<OfficeDocument>;
  addComment(id: string, text: string): Promise<OfficeDocument>;
  updateComment(id: string, commentId: string, text: string): Promise<OfficeDocument>;
  deleteComment(id: string, commentId: string): Promise<OfficeDocument>;
  exportDocument(
    document: Pick<OfficeDocument, 'id' | 'title'>,
    format: OfficeExportFormat,
  ): Promise<void>;
  importDocument(input: { filename: string; data: string }): Promise<OfficeDocument>;
  assist(input: OfficeAssistRequest): Promise<OfficeAssistResponse>;
}

/** Error message thrown by updateDocument when the server reports a 409 conflict. */
export const OFFICE_CONFLICT_ERROR = 'OFFICE_DOCUMENT_CONFLICT';

/** Reads a browser File as a base64 data URL for the import endpoint. */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function officeBase(): string {
  return `${apiBaseUrl()}/api/office`;
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) {
    return fallback;
  }
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      return fallback;
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}

function safeFilename(title: string, format: OfficeExportFormat): string {
  const cleaned = (title || 'document')
    // eslint-disable-next-line no-control-regex -- strip characters illegal in filenames
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'document'}.${format}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function createOfficeApi(): OfficeApi {
  return {
    listDocuments: async (kind) => {
      const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
      const response = await request.get<{ documents?: unknown[] }>(
        `${officeBase()}/documents${query}`,
      );
      return (response?.documents ?? []).map(normalizeSummary);
    },
    getDocument: async (id) => {
      const response = await request.get<{ document: unknown }>(
        `${officeBase()}/documents/${encodeURIComponent(id)}`,
      );
      return normalizeOfficeDocument(response?.document);
    },
    createDocument: async (input) => {
      const response = await request.post(`${officeBase()}/documents`, {
        kind: input.kind,
        title: input.title,
        ...(input.content ? { content: toRecord(input.content) } : {}),
      });
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    updateDocument: async (id, patch) => {
      try {
        const response = await request.patch(
          `${officeBase()}/documents/${encodeURIComponent(id)}`,
          {
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.content !== undefined ? { content: toRecord(patch.content) } : {}),
            ...(patch.baseUpdatedAt ? { baseUpdatedAt: patch.baseUpdatedAt } : {}),
          },
        );
        return normalizeOfficeDocument((response as { document?: unknown })?.document);
      } catch (error) {
        const response = (
          error as { response?: { status?: number; data?: { code?: string } } } | undefined
        )?.response;
        if (response?.status === 409 || response?.data?.code === OFFICE_CONFLICT_ERROR) {
          throw new Error(OFFICE_CONFLICT_ERROR);
        }
        throw error;
      }
    },
    deleteDocument: async (id) => {
      const response = await request.delete<{ deleted?: boolean }>(
        `${officeBase()}/documents/${encodeURIComponent(id)}`,
      );
      return response?.deleted === true;
    },
    duplicateDocument: async (id, title) => {
      const response = await request.post(
        `${officeBase()}/documents/${encodeURIComponent(id)}/duplicate`,
        title ? { title } : {},
      );
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    addComment: async (id, text) => {
      const response = await request.post(
        `${officeBase()}/documents/${encodeURIComponent(id)}/comments`,
        { text },
      );
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    updateComment: async (id, commentId, text) => {
      const response = await request.patch(
        `${officeBase()}/documents/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`,
        { text },
      );
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    deleteComment: async (id, commentId) => {
      const response = await request.delete(
        `${officeBase()}/documents/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`,
      );
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    exportDocument: async (document, format) => {
      const response = await request.authenticatedFetch(
        `${officeBase()}/documents/${encodeURIComponent(document.id)}/export?format=${format}`,
      );
      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const fallback = safeFilename(document.title, format);
      const filename = filenameFromDisposition(
        response.headers.get('Content-Disposition'),
        fallback,
      );
      downloadBlob(blob, filename);
    },
    importDocument: async (input) => {
      const response = await request.post(`${officeBase()}/documents/import`, {
        filename: input.filename,
        data: input.data,
      });
      return normalizeOfficeDocument((response as { document?: unknown })?.document);
    },
    assist: async (input) => {
      const response = (await request.post(`${officeBase()}/assist`, {
        kind: input.kind,
        action: input.action,
        prompt: input.prompt,
        ...(input.content ? { content: toRecord(input.content) } : {}),
      })) as {
        kind?: OfficeDocumentKind;
        action?: OfficeAssistRequest['action'];
        content?: unknown;
        source?: 'model' | 'deterministic';
        fallback?: boolean;
        explanation?: string;
      };
      return {
        kind: response?.kind ?? input.kind,
        action: response?.action ?? input.action,
        content: normalizeContentForKind(input.kind, response?.content),
        source: response?.source === 'model' ? 'model' : 'deterministic',
        fallback: response?.fallback === true,
        explanation: typeof response?.explanation === 'string' ? response.explanation : '',
      };
    },
  };
}

export const officeApi: OfficeApi = createOfficeApi();
