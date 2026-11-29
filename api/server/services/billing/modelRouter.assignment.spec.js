const { setModelAssignment, getModelAssignment, resolveModelChain } = require('./modelRouter');

describe('live model assignments', () => {
  const slug = 'ops-test-lane';

  it('applies an override without a config reload', () => {
    expect(resolveModelChain('free', slug, '')).toEqual([]);
    expect(setModelAssignment(slug, ['@cf/meta/llama-3.3-70b-instruct-fp8-fast'])).toBe(true);
    expect(resolveModelChain('free', slug, '')).toEqual([
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    ]);
    expect(getModelAssignment(slug)).toEqual(['@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
  });

  it('ignores an empty assignment', () => {
    expect(setModelAssignment('', ['x'])).toBe(false);
    expect(setModelAssignment(slug, [])).toBe(false);
    expect(getModelAssignment('missing-lane')).toBeNull();
  });

  it('returns a copy so callers cannot mutate the override', () => {
    setModelAssignment(slug, ['a-model']);
    const chain = resolveModelChain('free', slug, '');
    chain.push('injected');
    expect(resolveModelChain('free', slug, '')).toEqual(['a-model']);
  });
});
