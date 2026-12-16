import { logger } from '@librechat/data-schemas';
import { isUnsupportedScript } from '~/endpoints/custom/visionScript';

/**
 * OCR for PDF pages that have no text layer - scans, phone exports, photographed
 * documents. `parseDocument` extracts the text layer page by page; a page with
 * almost none is rendered to an image and read by a vision model, so a mixed
 * document (a typed cover followed by scans) is read in full instead of losing
 * every scanned page behind the typed one.
 */

export interface PdfOcrDeps {
  /** Reads one rendered page; returns the transcribed text. */
  recognize: (imageBase64: string, prompt: string) => Promise<string>;
  /** Renders the requested 1-based pages. Injectable so the flow is testable. */
  render?: (
    buffer: Buffer,
    pages: number[] | undefined,
    maxPages: number,
  ) => Promise<RenderedPage[]>;
  /**
   * Names the script of the first page, or null when it cannot tell. A document
   * written in a script no model reads is refused as a whole rather than
   * transcribed into invented text.
   */
  detectScript?: (imageBase64: string) => Promise<string | null>;
  /** Pages read per document; a long scan is truncated rather than unbounded. */
  maxPages?: number;
  /** Pages read at once. Each page is one vision call, so this bounds burst load. */
  concurrency?: number;
}

export interface RenderedPage {
  page: number;
  image: Buffer;
}

export interface PdfOcrPage {
  page: number;
  text: string;
}

/** A document written in a script no available model reads. Never transcribed. */
export class PdfScriptUnsupportedError extends Error {
  constructor(script: string) {
    super(
      `This document is written in ${script}, a script the reader cannot transcribe reliably. No text was extracted.`,
    );
    this.name = 'PdfScriptUnsupportedError';
  }
}

/** The prompt every OCR page is read with; kept here so it cannot drift per caller. */
export const PDF_OCR_PROMPT = [
  'Transcribe every line of text in this document page exactly as written, keeping the original script and language.',
  'Preserve the reading order and line breaks. Never transliterate or translate.',
  'If a word is unreadable, write [unreadable] instead of guessing.',
  'Output only the transcription, with no commentary.',
].join(' ');

/**
 * Pages read per document when the caller does not pass a budget. Twenty covers
 * a normal scanned report; `PDF_OCR_MAX_PAGES` raises or lowers it per deploy.
 */
export const DEFAULT_MAX_PAGES = 20;
const RENDER_SCALE = 2;
const DEFAULT_CONCURRENCY = 3;

/** Renders the given 1-based pages at 2x (~144 dpi) as JPEG buffers. */
export async function renderPdfPages(
  buffer: Buffer,
  pages: number[] | undefined,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<RenderedPage[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
  const budget = Math.max(maxPages, 0);
  /** No page list means "read the document from the start", capped by the budget. */
  const selected =
    pages ?? Array.from({ length: Math.min(pdf.numPages, budget) }, (_, index) => index + 1);
  const images: RenderedPage[] = [];

  try {
    for (const pageNumber of selected.slice(0, budget)) {
      if (pageNumber < 1 || pageNumber > pdf.numPages) {
        continue;
      }
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: RENDER_SCALE });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      // pdfjs types the context against its own DOM shim; the napi canvas is the
      // same 2d surface at runtime, and pdfjs 5 requires the canvas alongside it.
      await page.render({
        canvas: canvas as never,
        canvasContext: context as never,
        viewport,
      }).promise;
      images.push({ page: pageNumber, image: await canvas.encode('jpeg', 80) });
    }
  } finally {
    /** Without destroy() pdfjs keeps its worker and page buffers, which keeps
     *  the process alive and leaks one document per upload. */
    await pdf.destroy().catch(() => undefined);
  }

  return images;
}

/** Reads at most `limit` pages at a time, preserving input order in the result. */
async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Builds the OCR reader for `parseDocument`. A page that fails to read is
 * logged and dropped rather than failing the whole document: a scan with one
 * unreadable page is still worth every other page.
 *
 * `pages` is the list of 1-based pages to read; omitted means "all pages", and
 * the budget in `maxPages` still applies.
 */
export function createPdfOcr(
  deps: PdfOcrDeps,
): (buffer: Buffer, pages?: number[]) => Promise<PdfOcrPage[]> {
  const maxPages = deps.maxPages ?? DEFAULT_MAX_PAGES;
  const concurrency = deps.concurrency ?? DEFAULT_CONCURRENCY;
  const render = deps.render ?? renderPdfPages;

  return async function ocrPdf(buffer: Buffer, pages?: number[]): Promise<PdfOcrPage[]> {
    const budget = Math.max(maxPages, 0);
    if (budget === 0 || pages?.length === 0) {
      return [];
    }
    const selected = pages?.slice(0, budget);

    const rendered = await render(buffer, selected, budget);
    if (deps.detectScript != null && rendered.length > 0) {
      const script = await deps.detectScript(rendered[0].image.toString('base64'));
      if (script != null && isUnsupportedScript(script)) {
        logger.warn(`[pdfOcr] refused a document written in ${script.slice(0, 40)}`);
        throw new PdfScriptUnsupportedError(script.slice(0, 60));
      }
    }
    const read = await mapWithLimit(rendered, concurrency, async (page) => {
      try {
        const text = await deps.recognize(page.image.toString('base64'), PDF_OCR_PROMPT);
        return { page: page.page, text: text.trim() };
      } catch (error) {
        logger.warn(`[pdfOcr] page ${page.page} could not be read: ${(error as Error).message}`);
        return { page: page.page, text: '' };
      }
    });

    return read.filter((page) => page.text !== '');
  };
}
