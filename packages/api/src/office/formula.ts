import type { SheetContent } from './types';

export type FormulaScalar = number | string | boolean | null;

export interface EvaluatedCell {
  raw: string;
  value: FormulaScalar;
  error: string | null;
  display: string;
}

export interface EvaluatedSheet {
  rows: Array<{ rowId: string; cells: Record<string, EvaluatedCell> }>;
}

export const MAX_FORMULA_COLUMNS = 16384;
export const MAX_FORMULA_ROWS = 1_048_576;
const MAX_FORMULA_DEPTH = 64;

export function columnIndexToLetters(index: number): string {
  let n = index;
  let name = '';
  while (n >= 0) {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  }
  return name;
}

export function columnLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '#NUM!';
  }
  if (Object.is(value, -0)) {
    return '0';
  }
  const cleaned = parseFloat(value.toPrecision(12));
  return String(cleaned);
}

export function formatScalar(value: FormulaScalar): string {
  if (value == null) {
    return '';
  }
  if (typeof value === 'number') {
    return formatNumber(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  return value;
}

class FormulaError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = 'FormulaError';
  }
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'colon' }
  | { type: 'eof' };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"') {
      let value = '';
      i += 1;
      while (i < source.length) {
        if (source[i] === '"') {
          if (source[i + 1] === '"') {
            value += '"';
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        value += source[i];
        i += 1;
      }
      tokens.push({ type: 'string', value });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (!match) {
        throw new FormulaError('#ERROR!');
      }
      tokens.push({ type: 'number', value: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const match = /^[A-Za-z_$][A-Za-z0-9_$.]*/.exec(source.slice(i));
      if (!match) {
        throw new FormulaError('#ERROR!');
      }
      tokens.push({ type: 'ident', value: match[0] });
      i += match[0].length;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon' });
      i += 1;
      continue;
    }
    const twoChar = source.slice(i, i + 2);
    if (twoChar === '>=' || twoChar === '<=' || twoChar === '<>') {
      tokens.push({ type: 'op', value: twoChar });
      i += 2;
      continue;
    }
    if ('+-*/^&%<>='.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    throw new FormulaError('#ERROR!');
  }
  tokens.push({ type: 'eof' });
  return tokens;
}

type BinaryOp = '+' | '-' | '*' | '/' | '^' | '&' | '<' | '>' | '<=' | '>=' | '<>' | '=';

type Node =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'ref'; col: number; row: number }
  | { kind: 'range'; startCol: number; startRow: number; endCol: number; endRow: number }
  | { kind: 'unary'; op: '+' | '-'; arg: Node }
  | { kind: 'percent'; arg: Node }
  | { kind: 'binary'; op: BinaryOp; left: Node; right: Node }
  | { kind: 'call'; name: string; args: Node[] };

const CELL_REF_PATTERN = /^\$?([A-Za-z]{1,3})\$?(\d+)$/;

function parseCellRef(token: string): { col: number; row: number } | null {
  const match = CELL_REF_PATTERN.exec(token);
  if (!match) {
    return null;
  }
  const col = columnLettersToIndex(match[1]);
  // Row numbers are 1-based; row 1 is the column-label header row.
  const row = Number(match[2]);
  if (col < 0 || col >= MAX_FORMULA_COLUMNS || row < 1 || row > MAX_FORMULA_ROWS) {
    throw new FormulaError('#REF!');
  }
  return { col, row };
}

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  parse(): Node {
    const node = this.parseComparison();
    if (this.peek().type !== 'eof') {
      throw new FormulaError('#ERROR!');
    }
    return node;
  }

  private parseComparison(): Node {
    let left = this.parseConcat();
    while (
      this.peek().type === 'op' &&
      ['<', '>', '<=', '>=', '<>', '='].includes((this.peek() as { value: string }).value)
    ) {
      const op = (this.next() as { value: BinaryOp }).value;
      const right = this.parseConcat();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseConcat(): Node {
    let left = this.parseAdditive();
    while (this.peek().type === 'op' && (this.peek() as { value: string }).value === '&') {
      this.next();
      const right = this.parseAdditive();
      left = { kind: 'binary', op: '&', left, right };
    }
    return left;
  }

  private parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === 'op' &&
      ((this.peek() as { value: string }).value === '+' ||
        (this.peek() as { value: string }).value === '-')
    ) {
      const op = (this.next() as { value: '+' | '-' }).value;
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): Node {
    let left = this.parsePower();
    while (
      this.peek().type === 'op' &&
      ((this.peek() as { value: string }).value === '*' ||
        (this.peek() as { value: string }).value === '/')
    ) {
      const op = (this.next() as { value: '*' | '/' }).value;
      const right = this.parsePower();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parsePower(): Node {
    const left = this.parseUnary();
    if (this.peek().type === 'op' && (this.peek() as { value: string }).value === '^') {
      this.next();
      const right = this.parsePower();
      return { kind: 'binary', op: '^', left, right };
    }
    return left;
  }

  private parseUnary(): Node {
    const token = this.peek();
    if (token.type === 'op' && (token.value === '+' || token.value === '-')) {
      this.next();
      return { kind: 'unary', op: token.value, arg: this.parseUnary() };
    }
    let node = this.parsePrimary();
    while (this.peek().type === 'op' && (this.peek() as { value: string }).value === '%') {
      this.next();
      node = { kind: 'percent', arg: node };
    }
    return node;
  }

  private parsePrimary(): Node {
    const token = this.next();
    if (token.type === 'number') {
      return { kind: 'number', value: token.value };
    }
    if (token.type === 'string') {
      return { kind: 'string', value: token.value };
    }
    if (token.type === 'lparen') {
      const node = this.parseComparison();
      if (this.next().type !== 'rparen') {
        throw new FormulaError('#ERROR!');
      }
      return node;
    }
    if (token.type === 'ident') {
      if (this.peek().type === 'lparen') {
        this.next();
        const args: Node[] = [];
        if (this.peek().type !== 'rparen') {
          for (;;) {
            args.push(this.parseComparison());
            if (this.peek().type === 'comma') {
              this.next();
              continue;
            }
            break;
          }
        }
        if (this.next().type !== 'rparen') {
          throw new FormulaError('#ERROR!');
        }
        return { kind: 'call', name: token.value.toUpperCase(), args };
      }
      const upper = token.value.toUpperCase();
      if (upper === 'TRUE' || upper === 'FALSE') {
        return { kind: 'boolean', value: upper === 'TRUE' };
      }
      const ref = parseCellRef(token.value);
      if (ref) {
        if (this.peek().type === 'colon') {
          this.next();
          const endToken = this.next();
          if (endToken.type !== 'ident') {
            throw new FormulaError('#REF!');
          }
          const endRef = parseCellRef(endToken.value);
          if (!endRef) {
            throw new FormulaError('#REF!');
          }
          return {
            kind: 'range',
            startCol: Math.min(ref.col, endRef.col),
            startRow: Math.min(ref.row, endRef.row),
            endCol: Math.max(ref.col, endRef.col),
            endRow: Math.max(ref.row, endRef.row),
          };
        }
        return { kind: 'ref', col: ref.col, row: ref.row };
      }
      throw new FormulaError('#NAME?');
    }
    throw new FormulaError('#ERROR!');
  }
}

function parseFormula(expression: string): Node {
  return new Parser(tokenize(expression)).parse();
}

function isNumericString(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== '' && Number.isFinite(Number(trimmed));
}

function parseLiteral(raw: string): FormulaScalar {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if (/^(?:-?\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  if (/^true$/i.test(trimmed)) {
    return true;
  }
  if (/^false$/i.test(trimmed)) {
    return false;
  }
  return raw;
}

function toNumber(value: FormulaScalar): number {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (value == null) {
    return 0;
  }
  if (isNumericString(value)) {
    return Number(value.trim());
  }
  throw new FormulaError('#VALUE!');
}

function toBoolean(value: FormulaScalar): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (value == null) {
    return false;
  }
  return value.trim().length > 0 && value.trim().toUpperCase() !== 'FALSE';
}

export function evaluateSheet(content: SheetContent): EvaluatedSheet {
  const columns = content.columns ?? [];
  const rows = content.rows ?? [];
  const memo = new Map<string, EvaluatedCell>();

  const rawAt = (col: number, row: number): string => {
    if (col < 0 || col >= columns.length || row < 0 || row >= rows.length) {
      return '';
    }
    const column = columns[col];
    const sheetRow = rows[row];
    return sheetRow?.cells?.[column.id] ?? '';
  };

  /** `row` is the 1-based spreadsheet row; row 1 is the column-label header. */
  const evalCell = (col: number, row: number, stack: Set<string>, depth: number): FormulaScalar => {
    if (depth > MAX_FORMULA_DEPTH) {
      throw new FormulaError('#CIRC!');
    }
    if (col < 0 || col >= columns.length) {
      return null;
    }
    if (row === 1) {
      return columns[col]?.label ?? '';
    }
    const dataRowIndex = row - 2;
    if (dataRowIndex < 0 || dataRowIndex >= rows.length) {
      return null;
    }
    const key = `${col},${row}`;
    if (stack.has(key)) {
      throw new FormulaError('#CIRC!');
    }
    const raw = rawAt(col, dataRowIndex);
    const trimmed = raw.trim();
    if (!trimmed.startsWith('=')) {
      return parseLiteral(raw);
    }
    if (memo.has(key)) {
      const cached = memo.get(key) as EvaluatedCell;
      if (cached.error) {
        throw new FormulaError(cached.error);
      }
      return cached.value;
    }
    stack.add(key);
    try {
      const ast = parseFormula(trimmed.slice(1));
      const value = evalNode(ast, stack, depth + 1);
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new FormulaError('#NUM!');
      }
      return value;
    } finally {
      stack.delete(key);
    }
  };

  const evalScalar = (node: Node, stack: Set<string>, depth: number): FormulaScalar => {
    if (node.kind === 'range') {
      throw new FormulaError('#VALUE!');
    }
    if (node.kind === 'ref') {
      if (node.col >= columns.length || node.row > rows.length + 1) {
        return null;
      }
      return evalCell(node.col, node.row, stack, depth);
    }
    return evalNode(node, stack, depth);
  };

  const flattenArg = (node: Node, stack: Set<string>, depth: number): FormulaScalar[] => {
    if (node.kind === 'range') {
      const values: FormulaScalar[] = [];
      const endRow = Math.min(node.endRow, rows.length + 1);
      const endCol = Math.min(node.endCol, columns.length - 1);
      for (let r = Math.max(1, node.startRow); r <= endRow; r += 1) {
        for (let c = Math.max(0, node.startCol); c <= endCol; c += 1) {
          values.push(evalCell(c, r, stack, depth));
        }
      }
      return values;
    }
    return [evalScalar(node, stack, depth)];
  };

  const compareScalars = (left: FormulaScalar, right: FormulaScalar, op: BinaryOp): boolean => {
    const numeric =
      (typeof left === 'number' || typeof left === 'boolean' || left == null) &&
      (typeof right === 'number' || typeof right === 'boolean' || right == null);
    if (numeric) {
      const a = toNumber(left);
      const b = toNumber(right);
      if (op === '<') return a < b;
      if (op === '>') return a > b;
      if (op === '<=') return a <= b;
      if (op === '>=') return a >= b;
      if (op === '<>') return a !== b;
      return a === b;
    }
    const a = formatScalar(left).toLowerCase();
    const b = formatScalar(right).toLowerCase();
    if (op === '<') return a < b;
    if (op === '>') return a > b;
    if (op === '<=') return a <= b;
    if (op === '>=') return a >= b;
    if (op === '<>') return a !== b;
    return a === b;
  };

  const evalNode = (node: Node, stack: Set<string>, depth: number): FormulaScalar => {
    switch (node.kind) {
      case 'number':
        return node.value;
      case 'string':
        return node.value;
      case 'boolean':
        return node.value;
      case 'ref':
        return evalScalar(node, stack, depth);
      case 'range':
        throw new FormulaError('#VALUE!');
      case 'unary': {
        const value = toNumber(evalScalar(node.arg, stack, depth));
        return node.op === '-' ? -value : value;
      }
      case 'percent':
        return toNumber(evalScalar(node.arg, stack, depth)) / 100;
      case 'binary': {
        const left = evalScalar(node.left, stack, depth);
        const right = evalScalar(node.right, stack, depth);
        if (node.op === '&') {
          return `${formatScalar(left)}${formatScalar(right)}`;
        }
        if (
          node.op === '<' ||
          node.op === '>' ||
          node.op === '<=' ||
          node.op === '>=' ||
          node.op === '<>' ||
          node.op === '='
        ) {
          return compareScalars(left, right, node.op);
        }
        const a = toNumber(left);
        const b = toNumber(right);
        if (node.op === '+') {
          return a + b;
        }
        if (node.op === '-') {
          return a - b;
        }
        if (node.op === '*') {
          return a * b;
        }
        if (node.op === '/') {
          if (b === 0) {
            throw new FormulaError('#DIV/0!');
          }
          return a / b;
        }
        return Math.pow(a, b);
      }
      case 'call': {
        if (node.name === 'IF') {
          if (node.args.length < 2 || node.args.length > 3) {
            throw new FormulaError('#VALUE!');
          }
          const condition = toBoolean(evalScalar(node.args[0], stack, depth));
          if (condition) {
            return evalScalar(node.args[1], stack, depth);
          }
          return node.args[2] ? evalScalar(node.args[2], stack, depth) : false;
        }
        const values = node.args.flatMap((arg) => flattenArg(arg, stack, depth));
        const numbers = values.filter(
          (value): value is number => typeof value === 'number' && Number.isFinite(value),
        );
        switch (node.name) {
          case 'SUM':
            return numbers.reduce((sum, value) => sum + value, 0);
          case 'AVERAGE':
            if (numbers.length === 0) {
              throw new FormulaError('#DIV/0!');
            }
            return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
          case 'MIN':
            return numbers.length === 0 ? 0 : Math.min(...numbers);
          case 'MAX':
            return numbers.length === 0 ? 0 : Math.max(...numbers);
          case 'COUNT':
            return numbers.length;
          case 'COUNTA':
            return values.filter((value) => value !== null && value !== '').length;
          case 'ROUND': {
            if (node.args.length < 1 || node.args.length > 2) {
              throw new FormulaError('#VALUE!');
            }
            const value = toNumber(evalScalar(node.args[0], stack, depth));
            const digits =
              node.args.length === 2
                ? Math.trunc(toNumber(evalScalar(node.args[1], stack, depth)))
                : 0;
            const factor = Math.pow(10, digits);
            return Math.round(value * factor) / factor;
          }
          case 'ABS': {
            if (node.args.length !== 1) {
              throw new FormulaError('#VALUE!');
            }
            return Math.abs(toNumber(evalScalar(node.args[0], stack, depth)));
          }
          case 'AND':
            return values.length > 0 && values.every((value) => toBoolean(value));
          case 'OR':
            return values.some((value) => toBoolean(value));
          case 'NOT': {
            if (values.length !== 1) {
              throw new FormulaError('#VALUE!');
            }
            return !toBoolean(values[0]);
          }
          default:
            throw new FormulaError('#NAME?');
        }
      }
    }
  };

  const evaluatedRows = rows.map((sheetRow, rowIndex) => {
    const cells: Record<string, EvaluatedCell> = {};
    columns.forEach((column, colIndex) => {
      const raw = sheetRow.cells?.[column.id] ?? '';
      let value: FormulaScalar = null;
      let error: string | null = null;
      if (raw.trim().startsWith('=')) {
        const sheetRowNumber = rowIndex + 2;
        try {
          value = evalCell(colIndex, sheetRowNumber, new Set(), 0);
        } catch (caught) {
          error = caught instanceof FormulaError ? caught.code : '#ERROR!';
          value = null;
        }
        const evaluated: EvaluatedCell = {
          raw,
          value,
          error,
          display: error ?? formatScalar(value),
        };
        memo.set(`${colIndex},${sheetRowNumber}`, evaluated);
        cells[column.id] = evaluated;
      } else {
        value = parseLiteral(raw);
        cells[column.id] = { raw, value, error: null, display: formatScalar(value) };
      }
    });
    return { rowId: sheetRow.id, cells };
  });

  return { rows: evaluatedRows };
}
