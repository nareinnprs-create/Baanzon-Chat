/**
 * Minimal dependency-free PDF invoice writer. Produces a valid single-page
 * PDF (Helvetica text) from plain lines so plan/payment invoices can be
 * downloaded without adding a PDF library.
 */
function escapePdfText(value: string): string {
  return value.replace(/[\\()]/g, (ch) => `\\${ch}`).replace(/[^\x20-\x7e]/g, '?');
}

export interface InvoicePdfInput {
  title: string;
  lines: string[];
}

export function buildInvoicePdf(input: InvoicePdfInput): Buffer {
  const lines = [input.title, ...input.lines].slice(0, 60).map(escapePdfText);
  const contentLines = ['BT', '/F1 12 Tf', '50 800 Td', '16 TL'];
  for (let i = 0; i < lines.length; i += 1) {
    contentLines.push(`(${lines[i]}) Tj`, 'T*');
  }
  contentLines.push('ET');
  const stream = contentLines.join('\n');
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
