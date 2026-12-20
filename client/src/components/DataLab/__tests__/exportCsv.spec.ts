import { buildCsv } from '../exportCsv';

describe('Data Lab csv export', () => {
  it('serializes a header and rows with CRLF line endings', () => {
    expect(
      buildCsv(
        ['Name', 'Amount'],
        [
          ['Asha', 1250],
          ['Ravi', null],
        ],
      ),
    ).toBe('Name,Amount\r\nAsha,1250\r\nRavi,');
  });

  it('quotes cells containing commas, quotes and newlines', () => {
    expect(buildCsv(['Note'], [['a,b'], ['she said "hi"'], ['line1\nline2']])).toBe(
      'Note\r\n"a,b"\r\n"she said ""hi"""\r\n"line1\nline2"',
    );
  });
});
