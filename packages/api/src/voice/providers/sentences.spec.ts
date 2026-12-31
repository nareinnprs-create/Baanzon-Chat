import { createSentenceSplitter } from './sentences';

describe('createSentenceSplitter fast first clause', () => {
  it('splits the first clause early at a clause boundary before the sentence ends', () => {
    const splitter = createSentenceSplitter();
    expect(splitter.push('Sure, here is what I found: the answer is 42.')).toEqual([
      'Sure, here is what I found:',
    ]);
    expect(splitter.tail()).toBe('the answer is 42.');
  });

  it('does not split short clause fragments before the minimum length', () => {
    const splitter = createSentenceSplitter();
    expect(splitter.push('Sure, ')).toEqual([]);
    expect(splitter.push('let me check. ')).toEqual(['Sure, let me check.']);
  });

  it('only applies the early clause split to the first chunk', () => {
    const splitter = createSentenceSplitter();
    expect(splitter.push('First clause is long enough, ')).toEqual([
      'First clause is long enough,',
    ]);
    expect(splitter.push('second clause, still same sentence. ')).toEqual([
      'second clause, still same sentence.',
    ]);
  });

  it('soft-splits a long first sentence with no punctuation before maxLen', () => {
    const splitter = createSentenceSplitter(400, { firstClauseMaxChars: 60 });
    const out = splitter.push('word '.repeat(20));
    expect(out).toHaveLength(1);
    expect(out[0].length).toBeGreaterThan(40);
    expect(out[0].length).toBeLessThanOrEqual(60);
  });

  it('keeps decimals intact and force-splits runaway text', () => {
    const decimal = createSentenceSplitter();
    expect(decimal.push('Pi is 3.14 and counting')).toEqual([]);
    expect(decimal.tail()).toBe('Pi is 3.14 and counting');

    const runaway = createSentenceSplitter(60);
    const out = runaway.push('word '.repeat(30));
    expect(out).toHaveLength(1);
    expect(out[0].length).toBeGreaterThan(40);
  });
});
