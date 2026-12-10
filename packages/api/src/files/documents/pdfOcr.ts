import { logger } from '@librechat/data-schemas';

/**
 * OCR for PDFs whose text layer is empty - scans, phone exports, photographed
 * documents. `parseDocument` extracts the text layer; when a page has almost
 * none, the page is rendered to an image and read by a vision model instead of
 * failing with "No text found in document".
 */

export interface PdfOcrDeps {
  /** Reads one rendered page; returns the transcribed text. */
  recognize: (imageBase64: string, prompt: string) => Promise<string>;
  /** Renders PDF pages to JPEG buffers. Injectable so the flow is testable. */
  render?: (buffer: Buffer) => Promise<Buffer[]>;
  /** Pages read per document; a long scan is truncated rather than unbounded. */
  maxPages?: number;
}

/** The prompt every OCR page is read with; kept here so it cannot drift per caller. */
export const PDF_OCR_PROMPT = [
  'Transcribe every line of text in this document page exactly as written, keeping the original script and language.',
  'Preserve the reading order and line breaks. Never transliterate or translate.',
  'If a word is unreadable, write [unreadable] instead of guessing.',
  'Output only the transcription, with no commentary.',
].join(' ');

const DEFAULT_MAX_PAGES = 5;
const RENDER_SCALE = 2;

/** Renders up to `maxPages` pages at 2x (~144 dpi) as JPEG buffers. */
export async function renderPdfPages(
  buffer: Buffer,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<Buffer[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const images: Buffer[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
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
      images.push(await canvas.encode('jpeg', 80));
    }
  } finally {
    /** Without destroy() pdfjs keeps its worker and page buffers, which keeps
     *  the process alive and leaks one document per upload. */
    await pdf.destroy().catch(() => undefined);
  }

  return images;
}

/**
 * Builds the OCR reader for `parseDocument`. A page that fails to read is
 * logged and skipped rather than failing the whole document: a five-page scan
 * with one unreadable page is still worth four pages of text.
 */
export function createPdfOcr(deps: PdfOcrDeps): (buffer: Buffer) => Promise<string> {
  const render = deps.render ?? ((buffer: Buffer) => renderPdfPages(buffer, deps.maxPages));

  return async function ocrPdf(buffer: Buffer): Promise<string> {
    const pages = await render(buffer);
    const texts: string[] = [];
    for (const [index, page] of pages.entries()) {
      try {
        const text = await deps.recognize(page.toString('base64'), PDF_OCR_PROMPT);
        if (text.trim() !== '') {
          texts.push(text.trim());
        }
      } catch (error) {
        logger.warn(`[pdfOcr] page ${index + 1} could not be read: ${(error as Error).message}`);
      }
    }
    return texts.join('\n\n');
  };
}
