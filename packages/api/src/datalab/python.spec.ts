import {
  buildPythonSource,
  createDataLabPythonRunner,
  isDataLabPythonConfigured,
  parsePythonToolOutput,
} from './python';

const table = {
  columns: [
    { key: 'name', label: 'Name', type: 'string' },
    { key: 'amount', label: 'Amount', type: 'number' },
  ],
  rows: [{ name: 'A', amount: 10 }],
};

describe('Data Lab Python bridge helpers', () => {
  it('detects whether the Code API sandbox is configured', () => {
    expect(isDataLabPythonConfigured({})).toBe(false);
    expect(isDataLabPythonConfigured({ BAANZON_CODE_BASEURL: '   ' })).toBe(false);
    expect(isDataLabPythonConfigured({ BAANZON_CODE_BASEURL: 'http://code.test' })).toBe(true);
    expect(isDataLabPythonConfigured({ LIBRECHAT_CODE_BASEURL: 'http://code.test' })).toBe(true);
    expect(isDataLabPythonConfigured({ CODEAPI_JWT_ENABLED: 'true' })).toBe(true);
    expect(isDataLabPythonConfigured({ CODEAPI_AUTH_PROVIDER: 'both' })).toBe(true);
    expect(isDataLabPythonConfigured({ BAANZON_CODE_API_KEY: 'key' })).toBe(true);
    expect(createDataLabPythonRunner({})).toBeUndefined();
    expect(typeof createDataLabPythonRunner({ BAANZON_CODE_BASEURL: 'http://code.test' })).toBe(
      'function',
    );
  });

  it('embeds the table as base64 JSON ahead of the user snippet', () => {
    expect(buildPythonSource('print(1)')).toBe('print(1)');
    const source = buildPythonSource('print(ROWS[0]["amount"])', table);
    const match = source.match(/_base64\.b64decode\("([A-Za-z0-9+/=]+)"\)/);
    expect(match).not.toBeNull();
    const decoded = JSON.parse(Buffer.from(match![1], 'base64').toString('utf8'));
    expect(decoded).toEqual(table);
    expect(source).toContain('COLUMNS = DATA["columns"]');
    expect(source).toContain('ROWS = DATA["rows"]');
    expect(source.endsWith('print(ROWS[0]["amount"])')).toBe(true);
  });

  it('parses the Code API stdout/stderr envelope and plain outputs', () => {
    expect(parsePythonToolOutput('stdout:\n42\nstderr:\nwarn')).toEqual({
      stdout: '42',
      stderr: 'warn',
      exitCode: 0,
    });
    expect(parsePythonToolOutput('stdout:\nhello')).toEqual({
      stdout: 'hello',
      stderr: '',
      exitCode: 0,
    });
    expect(parsePythonToolOutput('plain output\n')).toEqual({
      stdout: 'plain output',
      stderr: '',
      exitCode: 0,
    });
    expect(
      parsePythonToolOutput({ content: [{ type: 'text', text: 'a' }, { text: 'b' }] }),
    ).toEqual({ stdout: 'a\nb', stderr: '', exitCode: 0 });
    expect(parsePythonToolOutput(null)).toEqual({ stdout: '', stderr: '', exitCode: 0 });
  });
});
