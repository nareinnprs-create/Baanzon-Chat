import { PDF_OCR_PROMPT, PdfScriptUnsupportedError, createPdfOcr } from './pdfOcr';

const pages = [
  { page: 1, image: Buffer.from('page-1') },
  { page: 2, image: Buffer.from('page-2') },
];

describe('createPdfOcr', () => {
  it('reads every rendered page with the transcription contract', async () => {
    const recognize = jest
      .fn()
      .mockResolvedValueOnce('Page one text')
      .mockResolvedValueOnce('Page two text');
    const ocr = createPdfOcr({
      recognize,
      render: async (_buffer, requested, maxPages) => {
        expect(requested).toBeUndefined();
        expect(maxPages).toBe(20);
        return pages;
      },
    });

    const text = await ocr(Buffer.from('pdf'));

    expect(text).toEqual([
      { page: 1, text: 'Page one text' },
      { page: 2, text: 'Page two text' },
    ]);
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(recognize.mock.calls[0][1]).toBe(PDF_OCR_PROMPT);
    expect(recognize.mock.calls[0][0]).toBe(Buffer.from('page-1').toString('base64'));
  });

  it('reads only the pages the caller asks for, keeping their page numbers', async () => {
    const recognize = jest.fn().mockResolvedValue('Scanned page text');
    const ocr = createPdfOcr({
      recognize,
      render: async (_buffer, requested) =>
        (requested ?? []).map((page) => ({ page, image: Buffer.from(`p${page}`) })),
    });

    const text = await ocr(Buffer.from('pdf'), [3, 7]);

    expect(text).toEqual([
      { page: 3, text: 'Scanned page text' },
      { page: 7, text: 'Scanned page text' },
    ]);
    expect(recognize).toHaveBeenCalledTimes(2);
  });

  it('drops a page that cannot be read instead of failing the document', async () => {
    const recognize = jest
      .fn()
      .mockRejectedValueOnce(new Error('model unavailable'))
      .mockResolvedValueOnce('Page two text');
    const ocr = createPdfOcr({ recognize, render: async () => pages });

    await expect(ocr(Buffer.from('pdf'))).resolves.toEqual([{ page: 2, text: 'Page two text' }]);
  });

  it('drops a page that comes back empty', async () => {
    const recognize = jest.fn().mockResolvedValue('   ');
    const ocr = createPdfOcr({
      recognize,
      render: async () => [{ page: 1, image: Buffer.from('page-1') }],
    });

    await expect(ocr(Buffer.from('pdf'))).resolves.toEqual([]);
  });

  it('returns nothing when the PDF renders no pages', async () => {
    const recognize = jest.fn();
    const ocr = createPdfOcr({ recognize, render: async () => [] });

    await expect(ocr(Buffer.from('pdf'))).resolves.toEqual([]);
    expect(recognize).not.toHaveBeenCalled();
  });

  it('never reads more pages than the budget allows', async () => {
    const recognize = jest.fn().mockResolvedValue('text');
    const ocr = createPdfOcr({
      recognize,
      maxPages: 2,
      render: async (_buffer, requested) =>
        (requested ?? []).map((page) => ({ page, image: Buffer.from('x') })),
    });

    const text = await ocr(Buffer.from('pdf'), [1, 2, 3, 4]);

    expect(text.map((entry) => entry.page)).toEqual([1, 2]);
    expect(recognize).toHaveBeenCalledTimes(2);
  });

  it('refuses a document in a script no model reads before transcribing it', async () => {
    const recognize = jest.fn().mockResolvedValue('invented text');
    const ocr = createPdfOcr({
      recognize,
      detectScript: async () => 'Ol Chiki',
      render: async () => [{ page: 1, image: Buffer.from('page-1') }],
    });

    await expect(ocr(Buffer.from('pdf'))).rejects.toBeInstanceOf(PdfScriptUnsupportedError);
    expect(recognize).not.toHaveBeenCalled();
  });

  it('transcribes normally when the script probe cannot answer', async () => {
    const recognize = jest.fn().mockResolvedValue('Tamil text');
    const ocr = createPdfOcr({
      recognize,
      detectScript: async () => null,
      render: async () => [{ page: 1, image: Buffer.from('page-1') }],
    });

    await expect(ocr(Buffer.from('pdf'))).resolves.toEqual([{ page: 1, text: 'Tamil text' }]);
  });
});
