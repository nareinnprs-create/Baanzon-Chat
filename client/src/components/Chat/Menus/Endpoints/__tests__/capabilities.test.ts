import type { TModelSpec } from 'librechat-data-provider';
import { formatContextLimit, getSpecCapabilities, isAgentSpec } from '../capabilities';

const baseSpec: TModelSpec = {
  name: 'my-spec',
  label: 'My Spec',
  preset: { endpoint: 'openai', model: 'gpt-5' },
};

describe('model selector capabilities', () => {
  it('returns no capabilities when the spec declares none', () => {
    expect(getSpecCapabilities(baseSpec)).toEqual([]);
    expect(getSpecCapabilities(undefined)).toEqual([]);
  });

  it('lists every truthy capability flag the spec carries', () => {
    const capabilities = getSpecCapabilities({
      ...baseSpec,
      webSearch: true,
      fileSearch: true,
      executeCode: true,
      memory: true,
      artifacts: 'default' as never,
      skills: true,
      mcpServers: ['docs'],
      subagents: { enabled: true },
      runInBackground: true,
    });

    expect(capabilities.map((capability) => capability.key)).toEqual([
      'web',
      'file',
      'code',
      'memory',
      'artifacts',
      'skills',
      'mcp',
      'subagents',
      'background',
    ]);
  });

  it('formats context limits compactly and ignores missing values', () => {
    expect(formatContextLimit(128000)).toBe('128K');
    expect(formatContextLimit(1_000_000)).toBe('1M');
    expect(formatContextLimit(1_500_000)).toBe('1.5M');
    expect(formatContextLimit(512)).toBe('512');
    expect(formatContextLimit(undefined)).toBeNull();
    expect(formatContextLimit(0)).toBeNull();
  });

  it('identifies agent specs by endpoint or agent id', () => {
    expect(isAgentSpec(baseSpec)).toBe(false);
    expect(isAgentSpec({ ...baseSpec, preset: { endpoint: 'agents' } })).toBe(true);
    expect(isAgentSpec({ ...baseSpec, preset: { agent_id: 'agent-1' } })).toBe(true);
  });
});
