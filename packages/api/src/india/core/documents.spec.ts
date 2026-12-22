import type { WireDocument } from './documents';
import {
  buildDocumentAction,
  classifyDocument,
  extractFields,
  extractTables,
  processDocument,
  runOcr,
} from './documents';

const FIXED_NOW = new Date('2026-12-22T06:00:00.000Z');

describe('India core documents', () => {
  it('classifies Indian document types from text and file names', () => {
    expect(
      classifyDocument('Board of Secondary Education\nRoll No: 123456\nMarks Obtained: 450/500'),
    ).toBe('marksheet');
    expect(
      classifyDocument(
        'TAX INVOICE\nGSTIN: 27ABCDE1234F1Z5\nInvoice No: INV-001\nTotal: ₹1,180.00',
      ),
    ).toBe('invoice');
    expect(classifyDocument('CASH MEMO\nPayment received Rs. 500')).toBe('receipt');
    expect(classifyDocument('Dr. Sharma Clinic\nRx\nTablet Paracetamol 500mg dosage')).toBe(
      'prescription',
    );
    expect(
      classifyDocument(
        'Pathology Lab Report\nPatient Name: Ravi\nHemoglobin 13.5\nReference Range',
      ),
    ).toBe('lab_report');
    expect(classifyDocument('Government of India\nAadhaar 1234 5678 9012')).toBe('aadhaar');
    expect(classifyDocument('Income Tax Department\nPermanent Account Number ABCDE1234F')).toBe(
      'pan',
    );
    expect(classifyDocument('Lecture Notes Chapter 1 Summary')).toBe('notes');
    expect(classifyDocument('', 'aadhaar-card.jpg')).toBe('aadhaar');
    expect(classifyDocument('hello world')).toBe('other');
  });

  it('extracts dates, amounts, GSTIN, invoice no, roll no and marks', () => {
    const invoice = extractFields(
      'TAX INVOICE\nDate: 22/12/2026\nGSTIN: 27ABCDE1234F1Z5\nInvoice No: INV-2026-01\nSubtotal ₹1,000.00\nGST ₹180.00\nTotal: ₹1,180.00',
    );
    expect(invoice.dates).toContain('22/12/2026');
    expect(invoice.gstin).toBe('27ABCDE1234F1Z5');
    expect(invoice.invoiceNo).toBe('INV-2026-01');
    expect(invoice.amounts).toEqual(expect.arrayContaining([1000, 180, 1180]));
    expect(invoice.totalAmount).toBe(1180);

    const marksheet = extractFields(
      'Name: Ravi Kumar\nRoll No: 2026CS001\nMathematics 85/100\nScience 90/100\nEnglish 78',
    );
    expect(marksheet.rollNo).toBe('2026CS001');
    expect(marksheet.name).toBe('Ravi Kumar');
    expect(marksheet.marks).toEqual([
      { subject: 'Mathematics', obtained: 85, max: 100 },
      { subject: 'Science', obtained: 90, max: 100 },
      { subject: 'English', obtained: 78 },
    ]);
  });

  it('extracts pipe and tab separated tables', () => {
    const tables = extractTables(
      '| Item | Qty | Amount |\n| --- | --- | --- |\n| Pen | 2 | 20 |\n\nItem\tQty\nBook\t1',
    );
    expect(tables).toHaveLength(2);
    expect(tables[0].rows).toEqual([
      ['Item', 'Qty', 'Amount'],
      ['Pen', '2', '20'],
    ]);
    expect(tables[1].rows).toEqual([
      ['Item', 'Qty'],
      ['Book', '1'],
    ]);
  });

  it('uses text directly, calls configured OCR providers and mocks outside production', async () => {
    const textResult = await runOcr({ text: 'hello' }, {});
    expect(textResult).toMatchObject({ text: 'hello', mode: 'text', provider: 'text' });

    const mockEnv = { NODE_ENV: 'development' };
    const first = await runOcr({ imageBase64: 'abc', fileName: 'bill.png' }, mockEnv);
    const second = await runOcr({ imageBase64: 'abc', fileName: 'bill.png' }, mockEnv);
    expect(first.mode).toBe('mock');
    expect(first.configured).toBe(false);
    expect(first.text).toBe(second.text);
    expect(first.text).toContain('Mock OCR for bill.png');

    const prod = await runOcr({ imageBase64: 'abc' }, { NODE_ENV: 'production' });
    expect(prod).toMatchObject({ mode: 'unconfigured', text: '', confidence: 0 });

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'OCR text from provider', confidence: 0.91 }),
    });
    const live = await runOcr(
      { imageUrl: 'https://example.com/bill.png', fileName: 'bill.png' },
      { NODE_ENV: 'production', OCR_API_URL: 'https://ocr.example/v1', OCR_API_KEY: 'secret' },
      fetchMock as unknown as typeof fetch,
    );
    expect(live).toMatchObject({
      text: 'OCR text from provider',
      mode: 'live',
      configured: true,
      provider: 'generic',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://ocr.example/v1',
      expect.objectContaining({ method: 'POST' }),
    );

    const failingFetch = jest.fn().mockResolvedValue({ ok: false, status: 502 });
    const fallback = await runOcr(
      { imageUrl: 'https://example.com/bill.png' },
      { NODE_ENV: 'development', OCR_API_URL: 'https://ocr.example/v1', OCR_API_KEY: 'secret' },
      failingFetch as unknown as typeof fetch,
    );
    expect(fallback.mode).toBe('mock');
    expect(fallback.error).toMatch(/502/);

    await expect(runOcr({}, {})).rejects.toThrow(/text or image is required/);
  });

  it('redacts PII while processing a document', async () => {
    const processed = await processDocument({
      input: {
        text: 'Government of India\nAadhaar 1234 5678 9012\nPhone 9876543210',
        fileName: 'aadhaar.jpg',
      },
      env: {},
      now: () => FIXED_NOW,
    });
    expect(processed.type).toBe('aadhaar');
    expect(processed.piiRedacted).toBe(true);
    expect(processed.text).toContain('[AADHAAR_REDACTED]');
    expect(processed.text).toContain('[PHONE_REDACTED]');
    expect(processed.text).not.toContain('1234 5678 9012');
    expect(processed.createdAt).toBe(FIXED_NOW.toISOString());
    expect(processed.mode).toBe('text');
  });

  it('builds useful study, expense, task and invoice action payloads', () => {
    const doc: WireDocument = {
      id: 'doc-1',
      type: 'invoice',
      title: 'shop-bill.pdf',
      text: 'TAX INVOICE\nName: Ravi\nInvoice No: INV-1\nGSTIN: 27ABCDE1234F1Z5\nTotal: ₹1,180.00',
      fields: {
        dates: ['22/12/2026'],
        amounts: [1180],
        totalAmount: 1180,
        gstin: '27ABCDE1234F1Z5',
        invoiceNo: 'INV-1',
        rollNo: null,
        marks: [],
        name: 'Ravi',
      },
      tables: [
        {
          rows: [
            ['Item', 'Amount'],
            ['Pen', '1180'],
          ],
        },
      ],
      piiRedacted: false,
      confidence: 0.99,
      createdAt: FIXED_NOW.toISOString(),
    };
    expect(buildDocumentAction(doc, 'study')).toMatchObject({
      action: 'study',
      studySet: { title: 'shop-bill.pdf', topic: 'invoice', sourceText: doc.text },
    });
    expect(buildDocumentAction(doc, 'expense')).toMatchObject({
      action: 'expense',
      expense: { amount: 1180, vendor: 'Ravi', date: '22/12/2026', sourceDocumentId: 'doc-1' },
    });
    expect(buildDocumentAction(doc, 'task')).toMatchObject({
      action: 'task',
      task: { title: 'Review invoice: shop-bill.pdf', sourceDocumentId: 'doc-1' },
    });
    expect(buildDocumentAction(doc, 'invoice')).toMatchObject({
      action: 'invoice',
      invoice: {
        invoiceNo: 'INV-1',
        gstin: '27ABCDE1234F1Z5',
        amount: 1180,
        customer: 'Ravi',
      },
    });
    expect(() => buildDocumentAction(doc, 'delete' as never)).toThrow(/Unsupported action/);
  });
});
