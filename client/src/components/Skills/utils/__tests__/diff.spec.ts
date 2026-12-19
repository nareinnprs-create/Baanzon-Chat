import { diffLines } from '../diff';

describe('diffLines', () => {
  it('marks removed and added lines around unchanged context', () => {
    const result = diffLines('one\ntwo\nthree', 'one\nTWO\nthree\nfour');
    expect(result).toEqual([
      { type: 'same', line: 'one' },
      { type: 'removed', line: 'two' },
      { type: 'added', line: 'TWO' },
      { type: 'same', line: 'three' },
      { type: 'added', line: 'four' },
    ]);
  });

  it('returns all same lines for identical text', () => {
    const result = diffLines('same\ntext', 'same\ntext');
    expect(result.every((line) => line.type === 'same')).toBe(true);
    expect(result).toHaveLength(2);
  });

  it('handles pure additions and pure removals', () => {
    expect(diffLines('a', 'a\nb').filter((line) => line.type === 'added')).toEqual([
      { type: 'added', line: 'b' },
    ]);
    expect(diffLines('a\nb', 'a').filter((line) => line.type === 'removed')).toEqual([
      { type: 'removed', line: 'b' },
    ]);
  });
});
