export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionError';
  }
}

type TokenType = 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'factorial';

interface Token {
  type: TokenType;
  value: string;
}

const FUNCTIONS = new Set([
  'sqrt',
  'cbrt',
  'abs',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'log10',
  'ln',
  'exp',
  'floor',
  'ceil',
  'round',
  'sign',
]);

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

function normalizeExpression(expression: string): string {
  return expression
    .replace(/[−–—]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/\s+/g, '');
}

function tokenize(expression: string): Token[] {
  const input = normalizeExpression(expression);
  if (!input) {
    throw new ExpressionError('Expression is empty');
  }
  const raw: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const char = input[index];
    if (/[0-9.]/.test(char)) {
      let end = index;
      let dots = 0;
      while (end < input.length && /[0-9.]/.test(input[end])) {
        if (input[end] === '.') dots += 1;
        end += 1;
      }
      const value = input.slice(index, end);
      if (dots > 1 || value === '.') {
        throw new ExpressionError(`Invalid number: ${value}`);
      }
      raw.push({ type: 'number', value });
      index = end;
      continue;
    }
    if (/[a-zA-Z_]/.test(char)) {
      let end = index;
      while (end < input.length && /[a-zA-Z0-9_]/.test(input[end])) {
        end += 1;
      }
      raw.push({ type: 'ident', value: input.slice(index, end).toLowerCase() });
      index = end;
      continue;
    }
    if ('+-*/^'.includes(char)) {
      raw.push({ type: 'op', value: char });
      index += 1;
      continue;
    }
    if (char === '(') {
      raw.push({ type: 'lparen', value: char });
      index += 1;
      continue;
    }
    if (char === ')') {
      raw.push({ type: 'rparen', value: char });
      index += 1;
      continue;
    }
    if (char === ',') {
      raw.push({ type: 'comma', value: char });
      index += 1;
      continue;
    }
    if (char === '!') {
      raw.push({ type: 'factorial', value: char });
      index += 1;
      continue;
    }
    throw new ExpressionError(`Unexpected character: ${char}`);
  }

  // Insert implicit multiplication: 2x, 2(x+1), (x+1)(x-1), pi r^2
  const tokens: Token[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const prev = raw[i - 1];
    const curr = raw[i];
    if (prev) {
      const prevEndsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        prev.type === 'factorial' ||
        (prev.type === 'ident' && !FUNCTIONS.has(prev.value));
      const currStartsValue =
        curr.type === 'number' ||
        curr.type === 'lparen' ||
        (curr.type === 'ident' && !FUNCTIONS.has(curr.value));
      const functionCall =
        prev.type === 'ident' && FUNCTIONS.has(prev.value) && curr.type === 'lparen';
      if (prevEndsValue && currStartsValue && !functionCall) {
        tokens.push({ type: 'op', value: '*' });
      }
    }
    tokens.push(curr);
  }
  return tokens;
}

function factorial(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 170) {
    throw new ExpressionError('Factorial expects an integer between 0 and 170');
  }
  let result = 1;
  for (let i = 2; i <= value; i += 1) {
    result *= i;
  }
  return result;
}

export interface EvaluateOptions {
  variables?: Record<string, number>;
  angleMode?: 'rad' | 'deg';
}

class Evaluator {
  private pos = 0;
  private readonly tokens: Token[];
  private readonly variables: Record<string, number>;
  private readonly angleMode: 'rad' | 'deg';

  constructor(tokens: Token[], options: EvaluateOptions = {}) {
    this.tokens = tokens;
    this.variables = options.variables ?? {};
    this.angleMode = options.angleMode ?? 'rad';
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token {
    const token = this.tokens[this.pos];
    if (!token) {
      throw new ExpressionError('Unexpected end of expression');
    }
    this.pos += 1;
    return token;
  }

  private matchOp(value: string): boolean {
    const token = this.peek();
    if (token && token.type === 'op' && token.value === value) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private toRadians(value: number): number {
    return this.angleMode === 'deg' ? (value * Math.PI) / 180 : value;
  }

  private fromRadians(value: number): number {
    return this.angleMode === 'deg' ? (value * 180) / Math.PI : value;
  }

  private callFunction(name: string, args: number[]): number {
    const arg = args[0];
    if (args.length !== 1) {
      throw new ExpressionError(`${name} expects one argument`);
    }
    switch (name) {
      case 'sqrt':
        if (arg < 0) throw new ExpressionError('sqrt of a negative number');
        return Math.sqrt(arg);
      case 'cbrt':
        return Math.cbrt(arg);
      case 'abs':
        return Math.abs(arg);
      case 'sin':
        return Math.sin(this.toRadians(arg));
      case 'cos':
        return Math.cos(this.toRadians(arg));
      case 'tan':
        return Math.tan(this.toRadians(arg));
      case 'asin':
        return this.fromRadians(Math.asin(arg));
      case 'acos':
        return this.fromRadians(Math.acos(arg));
      case 'atan':
        return this.fromRadians(Math.atan(arg));
      case 'sinh':
        return Math.sinh(arg);
      case 'cosh':
        return Math.cosh(arg);
      case 'tanh':
        return Math.tanh(arg);
      case 'log':
      case 'log10':
        if (arg <= 0) throw new ExpressionError('log of a non-positive number');
        return Math.log10(arg);
      case 'ln':
        if (arg <= 0) throw new ExpressionError('ln of a non-positive number');
        return Math.log(arg);
      case 'exp':
        return Math.exp(arg);
      case 'floor':
        return Math.floor(arg);
      case 'ceil':
        return Math.ceil(arg);
      case 'round':
        return Math.round(arg);
      case 'sign':
        return Math.sign(arg);
      default:
        throw new ExpressionError(`Unknown function: ${name}`);
    }
  }

  parse(): number {
    const value = this.parseExpression();
    if (this.pos < this.tokens.length) {
      throw new ExpressionError(`Unexpected token: ${this.tokens[this.pos].value}`);
    }
    if (!Number.isFinite(value)) {
      throw new ExpressionError('Expression did not evaluate to a finite number');
    }
    return value;
  }

  private parseExpression(): number {
    let left = this.parseTerm();
    for (;;) {
      if (this.matchOp('+')) {
        left += this.parseTerm();
      } else if (this.matchOp('-')) {
        left -= this.parseTerm();
      } else {
        return left;
      }
    }
  }

  private parseTerm(): number {
    let left = this.parseUnary();
    for (;;) {
      if (this.matchOp('*')) {
        left *= this.parseUnary();
      } else if (this.matchOp('/')) {
        const divisor = this.parseUnary();
        if (divisor === 0) {
          throw new ExpressionError('Division by zero');
        }
        left /= divisor;
      } else {
        return left;
      }
    }
  }

  private parseUnary(): number {
    if (this.matchOp('+')) {
      return this.parseUnary();
    }
    if (this.matchOp('-')) {
      return -this.parseUnary();
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePostfix();
    if (this.matchOp('^')) {
      const exponent = this.parseUnary();
      const result = base ** exponent;
      if (!Number.isFinite(result)) {
        throw new ExpressionError('Invalid exponentiation result');
      }
      return result;
    }
    return base;
  }

  private parsePostfix(): number {
    let value = this.parsePrimary();
    while (this.peek()?.type === 'factorial') {
      this.next();
      value = factorial(value);
    }
    return value;
  }

  private parsePrimary(): number {
    const token = this.next();
    if (token.type === 'number') {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new ExpressionError(`Invalid number: ${token.value}`);
      return value;
    }
    if (token.type === 'lparen') {
      const value = this.parseExpression();
      const close = this.next();
      if (close.type !== 'rparen') throw new ExpressionError('Missing closing parenthesis');
      return value;
    }
    if (token.type === 'ident') {
      if (FUNCTIONS.has(token.value)) {
        const open = this.next();
        if (open.type !== 'lparen') {
          throw new ExpressionError(`${token.value} expects parentheses`);
        }
        const args: number[] = [];
        if (this.peek()?.type !== 'rparen') {
          args.push(this.parseExpression());
          while (this.peek()?.type === 'comma') {
            this.next();
            args.push(this.parseExpression());
          }
        }
        const close = this.next();
        if (close.type !== 'rparen') throw new ExpressionError('Missing closing parenthesis');
        return this.callFunction(token.value, args);
      }
      if (token.value in this.variables) {
        const value = Number(this.variables[token.value]);
        if (!Number.isFinite(value)) throw new ExpressionError(`Invalid variable: ${token.value}`);
        return value;
      }
      if (token.value in CONSTANTS) {
        return CONSTANTS[token.value];
      }
      throw new ExpressionError(`Unknown variable: ${token.value}`);
    }
    throw new ExpressionError(`Unexpected token: ${token.value}`);
  }
}

/** Safe arithmetic evaluator; never uses eval/Function on user input. */
export function evaluateExpression(expression: string, options: EvaluateOptions = {}): number {
  return new Evaluator(tokenize(expression), options).parse();
}

export type Polynomial = number[];

function trimPolynomial(poly: number[]): number[] {
  const out = [...poly];
  while (out.length > 1 && Math.abs(out[out.length - 1]) < 1e-12) {
    out.pop();
  }
  return out.length === 0 ? [0] : out;
}

export function polyAdd(a: Polynomial, b: Polynomial): Polynomial {
  const length = Math.max(a.length, b.length);
  const out = new Array<number>(length).fill(0);
  for (let i = 0; i < length; i += 1) {
    out[i] = (a[i] ?? 0) + (b[i] ?? 0);
  }
  return trimPolynomial(out);
}

export function polySub(a: Polynomial, b: Polynomial): Polynomial {
  const length = Math.max(a.length, b.length);
  const out = new Array<number>(length).fill(0);
  for (let i = 0; i < length; i += 1) {
    out[i] = (a[i] ?? 0) - (b[i] ?? 0);
  }
  return trimPolynomial(out);
}

export function polyMul(a: Polynomial, b: Polynomial): Polynomial {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      out[i + j] += a[i] * b[j];
    }
  }
  return trimPolynomial(out);
}

export function polyPow(poly: Polynomial, exponent: number): Polynomial {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 12) {
    throw new ExpressionError('Polynomial exponent must be an integer between 0 and 12');
  }
  let result: Polynomial = [1];
  for (let i = 0; i < exponent; i += 1) {
    result = polyMul(result, poly);
  }
  return result;
}

export function polyDerivative(poly: Polynomial): Polynomial {
  if (poly.length <= 1) return [0];
  const out = new Array<number>(poly.length - 1).fill(0);
  for (let i = 1; i < poly.length; i += 1) {
    out[i - 1] = poly[i] * i;
  }
  return trimPolynomial(out);
}

export function polyIntegral(poly: Polynomial): Polynomial {
  const out = new Array<number>(poly.length + 1).fill(0);
  for (let i = 0; i < poly.length; i += 1) {
    out[i + 1] = poly[i] / (i + 1);
  }
  return trimPolynomial(out);
}

export function formatStudentNumber(value: number, digits = 6): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toFixed(digits));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function polynomialToString(poly: Polynomial, variable = 'x'): string {
  const trimmed = trimPolynomial(poly);
  const terms: string[] = [];
  for (let power = trimmed.length - 1; power >= 0; power -= 1) {
    const coeff = trimmed[power];
    if (Math.abs(coeff) < 1e-12) continue;
    const abs = formatStudentNumber(Math.abs(coeff));
    const sign = coeff < 0 ? '-' : '+';
    let body: string;
    if (power === 0) {
      body = abs;
    } else {
      const coeffPart = abs === '1' ? '' : abs;
      const powerPart = power === 1 ? variable : `${variable}^${power}`;
      body = `${coeffPart}${powerPart}`;
    }
    if (terms.length === 0) {
      terms.push(coeff < 0 ? `-${body}` : body);
    } else {
      terms.push(` ${sign} ${body}`);
    }
  }
  return terms.length === 0 ? '0' : terms.join('');
}

class PolyUnsupported extends Error {}

class PolyParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly variable: string,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token {
    const token = this.tokens[this.pos];
    if (!token) throw new PolyUnsupported('Unexpected end');
    this.pos += 1;
    return token;
  }

  private matchOp(value: string): boolean {
    const token = this.peek();
    if (token && token.type === 'op' && token.value === value) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  parse(): Polynomial {
    const result = this.parseExpression();
    if (this.pos < this.tokens.length) throw new PolyUnsupported('Unsupported token');
    return trimPolynomial(result);
  }

  private parseExpression(): Polynomial {
    let left = this.parseTerm();
    for (;;) {
      if (this.matchOp('+')) {
        left = polyAdd(left, this.parseTerm());
      } else if (this.matchOp('-')) {
        left = polySub(left, this.parseTerm());
      } else {
        return left;
      }
    }
  }

  private parseTerm(): Polynomial {
    let left = this.parseUnary();
    for (;;) {
      if (this.matchOp('*')) {
        left = polyMul(left, this.parseUnary());
      } else if (this.matchOp('/')) {
        const divisor = this.parseUnary();
        if (divisor.length !== 1 || divisor[0] === 0) {
          throw new PolyUnsupported('Only constant division is supported');
        }
        left = trimPolynomial(left.map((coeff) => coeff / divisor[0]));
      } else {
        return left;
      }
    }
  }

  private parseUnary(): Polynomial {
    if (this.matchOp('+')) return this.parseUnary();
    if (this.matchOp('-')) return trimPolynomial(this.parseUnary().map((coeff) => -coeff));
    return this.parsePower();
  }

  private parsePower(): Polynomial {
    const base = this.parsePrimary();
    if (this.matchOp('^')) {
      const exponentPoly = this.parseUnary();
      if (exponentPoly.length !== 1 || !Number.isInteger(exponentPoly[0])) {
        throw new PolyUnsupported('Only integer constant exponents are supported');
      }
      return polyPow(base, exponentPoly[0]);
    }
    return base;
  }

  private parsePrimary(): Polynomial {
    const token = this.next();
    if (token.type === 'number') {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new PolyUnsupported('Bad number');
      return [value];
    }
    if (token.type === 'lparen') {
      const value = this.parseExpression();
      const close = this.next();
      if (close.type !== 'rparen') throw new PolyUnsupported('Missing parenthesis');
      return value;
    }
    if (token.type === 'ident') {
      if (token.value === this.variable) return [0, 1];
      if (token.value in CONSTANTS) return [CONSTANTS[token.value]];
      throw new PolyUnsupported(`Unsupported symbol: ${token.value}`);
    }
    throw new PolyUnsupported(`Unsupported token: ${token.value}`);
  }
}

/** Parses a single-variable polynomial expression; returns null if unsupported. */
export function parsePolynomial(expression: string, variable = 'x'): Polynomial | null {
  try {
    const tokens = tokenize(expression);
    return new PolyParser(tokens, variable.toLowerCase()).parse();
  } catch {
    return null;
  }
}
