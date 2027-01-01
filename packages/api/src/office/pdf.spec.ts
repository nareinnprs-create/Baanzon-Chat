import { OFFICE_MAX_PDF_PAGES, OfficePdfLimitError, escapePdfText, generatePdf } from './pdf';

interface ParsedPdf {
  text: string;
  pageCount: number;
  objects: number;
  xrefOffset: number;
}

function parsePdf(buffer: Buffer): ParsedPdf {
  expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const text = buffer.toString('latin1');
  const startxref = /startxref\s+(\d+)\s+%%EOF/.exec(text);
  expect(startxref).not.toBeNull();
  const xrefOffset = Number(startxref![1]);
  expect(text.slice(xrefOffset, xrefOffset + 4)).toBe('xref');
  const xrefTail = text.slice(xrefOffset);
  const header = /xref\n0 (\d+)\n/.exec(xrefTail);
  expect(header).not.toBeNull();
  const size = Number(header![1]);
  const entryLines = xrefTail.slice(header![0].length).split('\n');
  expect(entryLines[0]).toBe('0000000000 65535 f ');
  for (let id = 1; id < size; id += 1) {
    const offset = Number(entryLines[id].slice(0, 10));
    expect(offset).toBeGreaterThan(0);
    expect(text.slice(offset, offset + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
  }
  const pageCount = (text.match(/\/Type \/Page\b/g) ?? []).length;
  return { text, pageCount, objects: size - 1, xrefOffset };
}

describe('office PDF writer', () => {
  it('writes a valid PDF for a doc with blocks and escapes text', () => {
    const pdf = generatePdf('doc', 'Quarterly (Brief) \\ Draft', {
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Overview' },
        { id: 'b2', type: 'paragraph', text: 'Hello (world) \\ path <tag> Café — ok' },
        { id: 'b3', type: 'list', items: ['First item', 'Second item'], ordered: true },
        { id: 'b4', type: 'code', text: 'const x = 1;' },
        {
          id: 'b5',
          type: 'table',
          rows: [
            ['Name', 'Value'],
            ['Alpha', '42'],
          ],
          caption: 'Table caption',
        },
        { id: 'b6', type: 'image', url: 'https://x.test/a.png', alt: 'Chart' },
        { id: 'b7', type: 'link', text: 'Source', url: 'https://example.test' },
      ],
    });

    const parsed = parsePdf(pdf);
    expect(parsed.pageCount).toBe(1);
    expect(parsed.text).toContain('%%EOF');
    expect(parsed.text).toContain('Hello \\(world\\) \\\\ path <tag> Caf? ? ok');
    expect(parsed.text).toContain('1. First item');
    expect(parsed.text).toContain('const x = 1;');
    expect(parsed.text).toContain('Name | Value');
    expect(parsed.text).toContain('[Image: Chart]');
    expect(parsed.text).toContain('Source \\(https://example.test\\)');
    expect(parsed.text).toContain('Quarterly \\(Brief\\) \\\\ Draft');
  });

  it('rejects PDFs above the page limit with a typed error', () => {
    const blocks = Array.from({ length: 200 }, (_, index) => ({
      id: `b${index}`,
      type: 'paragraph',
      text: `${index}: ${'long line of text '.repeat(500)}`,
    }));
    expect(() => generatePdf('doc', 'Huge', { blocks })).toThrow(OfficePdfLimitError);
    expect(OFFICE_MAX_PDF_PAGES).toBe(300);
  });

  it('paginates long documents and keeps every xref offset valid', () => {
    const blocks = Array.from({ length: 40 }, (_, index) => ({
      id: `b${index}`,
      type: 'paragraph',
      text: `Paragraph ${index + 1}: ${'lorem ipsum dolor sit amet '.repeat(8)}`,
    }));
    const pdf = generatePdf('doc', 'Long document', { blocks });
    const parsed = parsePdf(pdf);
    expect(parsed.pageCount).toBeGreaterThan(1);
    expect(parsed.text).toContain('Paragraph 40');
  });

  it('renders each slide on its own page', () => {
    const pdf = generatePdf('slides', 'Deck', {
      slides: [
        { id: 's1', layout: 'title', title: 'Hello <Slide>', bullets: ['One', 'Two'] },
        {
          id: 's2',
          layout: 'image',
          title: 'Second',
          bullets: ['Three'],
          notes: 'Speaker note',
          image: { url: 'https://x.test/a.png', alt: 'Diagram' },
        },
      ],
    });
    const parsed = parsePdf(pdf);
    expect(parsed.pageCount).toBe(2);
    expect(parsed.text).toContain('Slide 1');
    expect(parsed.text).toContain('Hello <Slide>');
    expect(parsed.text).toContain('- Three');
    expect(parsed.text).toContain('[Image: Diagram]');
    expect(parsed.text).toContain('Notes: Speaker note');
  });

  it('renders sheets with evaluated formula values', () => {
    const pdf = generatePdf('sheet', 'Budget', {
      columns: [
        { id: 'c1', label: 'Item' },
        { id: 'c2', label: 'Cost' },
      ],
      rows: [
        { id: 'r1', cells: { c1: 'Hosting', c2: '10' } },
        { id: 'r2', cells: { c1: 'Total', c2: '=1+2' } },
      ],
    });
    const parsed = parsePdf(pdf);
    expect(parsed.pageCount).toBe(1);
    expect(parsed.text).toContain('Item | Cost');
    expect(parsed.text).toContain('Hosting | 10');
    expect(parsed.text).toContain('Total | 3');
  });

  it('escapes PDF literal strings directly', () => {
    expect(escapePdfText('a(b)\\c')).toBe('a\\(b\\)\\\\c');
    expect(escapePdfText('line1\nline2')).toBe('line1\nline2');
    expect(escapePdfText('é')).toBe('?');
  });
});
