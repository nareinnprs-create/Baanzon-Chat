import {
  buildSkillSampleSystemPrompt,
  runSkillSample,
  SkillSampleUnavailableError,
} from './runtimeTest';

describe('buildSkillSampleSystemPrompt', () => {
  it('includes the skill name, description, and body', () => {
    const prompt = buildSkillSampleSystemPrompt({
      name: 'demo',
      description: 'Does demo things',
      body: '# Demo\nFollow these steps.',
    });
    expect(prompt).toContain('Skill: demo');
    expect(prompt).toContain('Description: Does demo things');
    expect(prompt).toContain('Instructions:\n# Demo\nFollow these steps.');
  });
});

describe('runSkillSample', () => {
  it('throws a typed unavailable error when Cloudflare credentials are missing', async () => {
    await expect(
      runSkillSample({ skill: { body: '# Demo' }, sampleInput: 'hi', env: {} }),
    ).rejects.toBeInstanceOf(SkillSampleUnavailableError);
  });

  it('rejects empty and oversized sample inputs', async () => {
    await expect(
      runSkillSample({ skill: { body: '# Demo' }, sampleInput: '  ', env: {} }),
    ).rejects.toThrow('non-empty');
    await expect(
      runSkillSample({ skill: { body: '# Demo' }, sampleInput: 'x'.repeat(8001), env: {} }),
    ).rejects.toThrow('at most 8000');
  });

  it('calls the Cloudflare chat completions endpoint and returns the content', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'done' } }] }),
    });
    const output = await runSkillSample({
      skill: { name: 'demo', body: '# Demo' },
      sampleInput: 'run it',
      env: { CF_ACCOUNT_ID: 'acct', CF_API_TOKEN: 'token' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(output).toBe('done');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toContain('/accounts/acct/ai/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('# Demo');
    expect(body.messages[1]).toEqual({ role: 'user', content: 'run it' });
  });
});
