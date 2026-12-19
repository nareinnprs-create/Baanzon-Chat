import { parseCases } from '../AgentEvals';

jest.mock('~/data-provider', () => ({
  useEvalRuns: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('AgentEvals parseCases', () => {
  it('keeps the default case-insensitive contains assertion for plain expected text', () => {
    expect(parseCases('What is 2+2? => 4')).toEqual([
      {
        name: 'case 1',
        input: 'What is 2+2?',
        expected: '4',
        assertions: [{ type: 'contains', value: '4', caseSensitive: false }],
      },
    ]);
  });

  it('parses explicit assertion prefixes including new assertion types', () => {
    const cases = parseCases(
      [
        'Say hello => starts_with: Hello',
        'Say bye => ends_with: bye',
        'No error => not_contains: error',
        'Return json => json: {"ok":true}',
        'Return any json => json:',
        'Return a number => numeric: 10',
        'Match digits => regex: ^[0-9]+$',
      ].join('\n'),
    );
    expect(cases).not.toBeNull();
    expect(cases?.map((item) => item.assertions)).toEqual([
      [{ type: 'starts_with', value: 'Hello' }],
      [{ type: 'ends_with', value: 'bye' }],
      [{ type: 'not_contains', value: 'error' }],
      [{ type: 'json', value: '{"ok":true}' }],
      [{ type: 'json', value: '' }],
      [{ type: 'numeric', value: '10' }],
      [{ type: 'regex', value: '^[0-9]+$' }],
    ]);
  });

  it('treats non-type colons in expected text as plain contains text', () => {
    expect(parseCases('Fail => Error: bad')?.[0]?.assertions).toEqual([
      { type: 'contains', value: 'Error: bad', caseSensitive: false },
    ]);
  });

  it('rejects malformed lines and empty assertion values for required-value types', () => {
    expect(parseCases('no arrow')).toBeNull();
    expect(parseCases('question => exact:')).toBeNull();
    expect(parseCases('question => ')).toBeNull();
    expect(parseCases('')).toBeNull();
  });
});
