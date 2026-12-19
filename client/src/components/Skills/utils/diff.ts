export type DiffLineType = 'same' | 'added' | 'removed';

export interface DiffLine {
  type: DiffLineType;
  line: string;
}

/**
 * Line diff (LCS after trimming the common prefix/suffix) used by the skill
 * version viewer. `removed` lines are from `before`; `added` lines are from
 * `after`.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++;
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const result: DiffLine[] = [];
  for (let i = 0; i < start; i++) {
    result.push({ type: 'same', line: a[i] });
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const dp: Uint32Array[] = Array.from(
    { length: midA.length + 1 },
    () => new Uint32Array(midB.length + 1),
  );
  for (let i = midA.length - 1; i >= 0; i--) {
    for (let j = midB.length - 1; j >= 0; j--) {
      dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) {
      result.push({ type: 'same', line: midA[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'removed', line: midA[i] });
      i++;
    } else {
      result.push({ type: 'added', line: midB[j] });
      j++;
    }
  }
  while (i < midA.length) {
    result.push({ type: 'removed', line: midA[i++] });
  }
  while (j < midB.length) {
    result.push({ type: 'added', line: midB[j++] });
  }
  for (let k = endA + 1; k < a.length; k++) {
    result.push({ type: 'same', line: a[k] });
  }
  return result;
}
