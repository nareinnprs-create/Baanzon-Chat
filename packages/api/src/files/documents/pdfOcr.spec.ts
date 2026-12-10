import { PDF_OCR_PROMPT, createPdfOcr } from './pdfOcr';

const pages = () => [Buffer.from('page-1'), Buffer.from('page-2')];

describe('createPdfOcr', () => {
  it('reads every rendered page with the transcription contract', async () => {
    const recognize = jest
      .fn()
      .mockResolvedValueOnce('Page one text')
      .mockResolvedValueOnce('Page two text');
    const ocr = createPdfOcr({ recognize, render: async () => pages() });

    const text = await ocr(Buffer.from('pdf'));

    expect(text).toBe('Page one text\n\nPage two text');
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(recognize.mock.calls[0][1]).toBe(PDF_OCR_PROMPT);
    expect(recognize.mock.calls[0][0]).toBe(Buffer.from('page-1').toString('base64'));
  });

  it('skips a page that cannot be read instead of failing the document', async () => {
    const recognize = jest
      .fn()
      .mockRejectedValueOnce(new Error('model unavailable'))
      .mockResolvedValueOnce('Page two text');
    const ocr = createPdfOcr({ recognize, render: async () => pages() });

    await expect(ocr(Buffer.from('pdf'))).resolves.toBe('Page two text');
  });

  it('drops a page that comes back empty', async () => {
    const recognize = jest.fn().mockResolvedValue('   ');
    const ocr = createPdfOcr({ recognize, render: async () => [Buffer.from('page-1')] });

    await expect(ocr(Buffer.from('pdf'))).resolves.toBe('');
  });

  it('returns nothing when the PDF renders no pages', async () => {
    const recognize = jest.fn();
    const ocr = createPdfOcr({ recognize, render: async () => [] });

    await expect(ocr(Buffer.from('pdf'))).resolves.toBe('');
    expect(recognize).not.toHaveBeenCalled();
  });
});
