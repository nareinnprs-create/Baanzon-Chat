/**
 * @jest-environment jsdom
 */
import { normalizeToolApproval, parseToolApprovalPatterns } from '../ToolApprovalSettings';

describe('ToolApprovalSettings helpers', () => {
  it('parses comma-separated tool patterns and drops blanks', () => {
    expect(parseToolApprovalPatterns(' mcp:github:*, read_* ,, ')).toEqual([
      'mcp:github:*',
      'read_*',
    ]);
    expect(parseToolApprovalPatterns('   ')).toBeUndefined();
  });

  it('normalizes overrides and returns undefined when nothing remains', () => {
    expect(normalizeToolApproval(undefined, {})).toBeUndefined();
    expect(
      normalizeToolApproval(undefined, {
        mode: 'dontAsk',
        ask: ['write_*'],
        reason: '  Confirm {tool}  ',
      }),
    ).toEqual({
      mode: 'dontAsk',
      ask: ['write_*'],
      reason: 'Confirm {tool}',
    });
    expect(
      normalizeToolApproval(
        { mode: 'default', allow: ['read_*'] },
        { allow: undefined, mode: undefined },
      ),
    ).toBeUndefined();
  });
});
