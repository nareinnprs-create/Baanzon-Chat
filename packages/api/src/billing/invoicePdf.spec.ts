import { buildInvoicePdf } from './invoicePdf';

describe('buildInvoicePdf', () => {
  it('builds a valid minimal PDF with escaped text and xref', () => {
    const pdf = buildInvoicePdf({
      title: 'Baanzon Chat - GST Invoice',
      lines: ['Invoice: BZP-202612-0001', 'Plan: (Pro) 100% \\ test'],
    });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('BZP-202612-0001');
    expect(text).toContain('\\(Pro\\) 100% \\\\ test');
    expect(text).toContain('startxref');
    expect(text.trim().endsWith('%%EOF')).toBe(true);
  });
});
