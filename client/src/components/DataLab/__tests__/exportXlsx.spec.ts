import { buildXlsx } from '../exportXlsx';

const decoder = new TextDecoder();

function zipText(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

describe('Data Lab xlsx export', () => {
  it('writes a stored zip with the five OOXML parts', () => {
    const bytes = buildXlsx(
      ['Name', 'Amount'],
      [
        ['Asha', 1250],
        ['Ravi', 300],
      ],
    );
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const text = zipText(bytes);
    expect(text).toContain('[Content_Types].xml');
    expect(text).toContain('xl/workbook.xml');
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('<t xml:space="preserve">Asha</t>');
    expect(text).toContain('<v>1250</v>');
    expect(text).toContain('<t xml:space="preserve">Amount</t>');
  });

  it('escapes XML-sensitive characters in cell text', () => {
    const text = zipText(buildXlsx(['A & B'], [['<tag> "quoted"']]));
    expect(text).toContain('A &amp; B');
    expect(text).toContain('&lt;tag&gt; &quot;quoted&quot;');
  });

  it('ends with an end-of-central-directory record', () => {
    const bytes = buildXlsx(['A'], [['1']]);
    const tail = bytes.slice(bytes.length - 22);
    expect(tail[0]).toBe(0x50);
    expect(tail[1]).toBe(0x4b);
    expect(tail[2]).toBe(0x05);
    expect(tail[3]).toBe(0x06);
  });
});
