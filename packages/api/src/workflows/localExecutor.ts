import type { StepResult, WorkflowExecutionContext, WorkflowExecutor } from './types';

/**
 * Local step executor: runs every effect this deployment can honor natively —
 * `http` (fetch with the attempt signal), `transform` (variable merge),
 * `branch` (variable comparison), `tool` and `custom` (injected handlers) —
 * and fails unknown step types with a clear unsupported error.
 *
 * `transform` input: `{ set?: Record<string, unknown>, result?: unknown }` —
 * `set` merges into the run variables, and the step output is `result` when
 * provided, otherwise a shallow copy of the variables after the merge.
 * `branch` input: `{ variable: string, equals?: unknown }` — the edge is
 * `then` when the variable deep-equals `equals` (default `true`), else `else`.
 * `http` input: `{ url, method?, headers?, body?, json? }` — non-2xx responses
 * fail the step; JSON responses are parsed into the step output.
 * `tool` input: `{ name: string, args?: unknown, input?: unknown }` — resolves
 * `name` in `tools`, passing `args ?? input ?? {}` to the handler. Built-ins:
 * `calculator`, `http_request`, `json_extract`, `date_format` and `template`.
 * `custom` input: `{ handler: string, input?: unknown, args?: unknown }` —
 * resolves `handler` in `customHandlers`, passing `input ?? args ?? {}`.
 * Built-in custom handler: `template`.
 */
export type WorkflowStepHandler = (
  input: unknown,
  context: WorkflowExecutionContext,
) => Promise<unknown> | unknown;

export interface LocalWorkflowExecutorOptions {
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
  /** Named tool handlers; overrides the built-in tools. */
  tools?: Record<string, WorkflowStepHandler>;
  /** Named custom handlers; overrides the built-in `template` handler. */
  customHandlers?: Record<string, WorkflowStepHandler>;
}

function evaluateCalculator(expression: string): number {
  const compact = expression.replace(/\s+/g, '');
  const tokens = compact.match(/\d+(?:\.\d+)?|[()+\-*/%]/g) ?? [];
  if (tokens.length === 0 || tokens.join('') !== compact) {
    throw new Error(`Invalid calculator expression "${expression}"`);
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const parseExpr = (): number => {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[pos++];
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  };
  const parseTerm = (): number => {
    let value = parseUnary();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = tokens[pos++];
      const rhs = parseUnary();
      if ((op === '/' || op === '%') && rhs === 0) {
        throw new Error('Division by zero');
      }
      if (op === '*') {
        value *= rhs;
      } else if (op === '/') {
        value /= rhs;
      } else {
        value %= rhs;
      }
    }
    return value;
  };
  const parseUnary = (): number => {
    if (peek() === '-') {
      pos++;
      return -parseUnary();
    }
    if (peek() === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };
  const parsePrimary = (): number => {
    const token = tokens[pos++];
    if (token === '(') {
      const value = parseExpr();
      if (tokens[pos++] !== ')') {
        throw new Error('Unbalanced parentheses');
      }
      return value;
    }
    if (token === undefined || !/^\d/.test(token)) {
      throw new Error(`Unexpected token "${token ?? ''}"`);
    }
    return Number(token);
  };
  const result = parseExpr();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected token "${tokens[pos]}"`);
  }
  return result;
}

function renderTemplate(input: unknown, context: WorkflowExecutionContext, label: string): string {
  let template: unknown = typeof input === 'string' ? input : undefined;
  if (template === undefined && typeof input === 'object' && input !== null) {
    const record = input as { template?: unknown; input?: unknown };
    template = record.template ?? record.input;
  }
  if (typeof template !== 'string') {
    throw new Error(`${label} requires a "template" string`);
  }
  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_match, key: string) => {
    const value = context.variables[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

function extractJsonPath(data: unknown, path: string): unknown {
  const normalized = path.trim().replace(/^\$\.?/, '');
  if (normalized === '') {
    return data;
  }
  const segments = normalized.match(/[^.[\]]+/g) ?? [];
  let current: unknown = data;
  for (const rawSegment of segments) {
    if (current == null) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const index = Number(rawSegment);
      if (!Number.isInteger(index)) {
        return undefined;
      }
      current = current[index];
      continue;
    }
    if (typeof current === 'object') {
      const key = rawSegment.replace(/^['"]|['"]$/g, '');
      current = (current as Record<string, unknown>)[key];
      continue;
    }
    return undefined;
  }
  return current;
}

function evaluateJsonExtract(input: unknown): unknown {
  if (input == null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('json_extract requires an object input with "path"');
  }
  const record = input as { data?: unknown; text?: unknown; path?: unknown };
  if (typeof record.path !== 'string' || record.path.trim() === '') {
    throw new Error('json_extract requires a "path" string');
  }
  let data: unknown;
  if (record.data !== undefined) {
    data = record.data;
  } else if (typeof record.text === 'string') {
    try {
      data = JSON.parse(record.text) as unknown;
    } catch (error) {
      throw new Error(
        `json_extract could not parse JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  } else {
    throw new Error('json_extract requires "data" or "text"');
  }
  return extractJsonPath(data, record.path);
}

function evaluateDateFormat(input: unknown): string {
  let raw: unknown;
  let format: unknown;
  if (typeof input === 'string') {
    raw = input;
  } else if (input != null && typeof input === 'object' && !Array.isArray(input)) {
    const record = input as { date?: unknown; format?: unknown };
    raw = record.date;
    format = record.format;
  } else if (input !== undefined && input !== null) {
    raw = input;
  }
  let date: Date;
  if (raw === undefined || raw === null || raw === '') {
    date = new Date();
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    date = new Date(raw as string | number);
  }
  if (Number.isNaN(date.getTime())) {
    throw new Error(`date_format: invalid date "${String(raw)}"`);
  }
  const fmt = typeof format === 'string' && format.trim() !== '' ? format.trim() : 'iso';
  const lower = fmt.toLowerCase();
  if (lower === 'iso') {
    return date.toISOString();
  }
  const pad = (value: number): string => String(value).padStart(2, '0');
  const tokens: Record<string, string> = {
    YYYY: String(date.getUTCFullYear()),
    MM: pad(date.getUTCMonth() + 1),
    DD: pad(date.getUTCDate()),
    HH: pad(date.getUTCHours()),
    mm: pad(date.getUTCMinutes()),
    ss: pad(date.getUTCSeconds()),
  };
  if (lower === 'date') {
    return `${tokens.YYYY}-${tokens.MM}-${tokens.DD}`;
  }
  if (lower === 'time') {
    return `${tokens.HH}:${tokens.mm}:${tokens.ss}`;
  }
  return fmt.replace(/YYYY|MM|DD|HH|mm|ss/g, (token) => tokens[token] ?? token);
}

function createDefaultTools(fetchImpl: typeof fetch): Record<string, WorkflowStepHandler> {
  return {
    calculator: (input) => {
      let expression: unknown = typeof input === 'string' ? input : undefined;
      if (expression === undefined && typeof input === 'object' && input !== null) {
        expression = (input as { expression?: unknown }).expression;
      }
      if (typeof expression !== 'string' || expression.trim() === '') {
        throw new Error('calculator requires an "expression" string');
      }
      return evaluateCalculator(expression);
    },
    http_request: async (input, context) => {
      if (input == null || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error('http_request requires an object input with a "url"');
      }
      const outcome = await performHttp(
        input as HttpInput,
        fetchImpl,
        context.signal,
        'http_request',
      );
      if (outcome.error != null) {
        throw new Error(outcome.error);
      }
      return outcome.output;
    },
    json_extract: (input) => evaluateJsonExtract(input),
    date_format: (input) => evaluateDateFormat(input),
    template: (input, context) => renderTemplate(input, context, 'template'),
  };
}

const defaultCustomHandlers: Record<string, WorkflowStepHandler> = {
  template: (input, context) => renderTemplate(input, context, 'template handler'),
};

function nowIso(): string {
  return new Date().toISOString();
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function baseResult(ctx: WorkflowExecutionContext): StepResult {
  const startedAt = nowIso();
  return {
    stepId: ctx.step.id,
    status: 'succeeded',
    attempts: ctx.attempt,
    startedAt,
    finishedAt: startedAt,
    durationMs: 0,
  };
}

interface HttpInput {
  url?: unknown;
  method?: unknown;
  headers?: Record<string, string>;
  body?: unknown;
  json?: unknown;
}

interface HttpOutcome {
  output: unknown;
  error?: string;
}

async function performHttp(
  input: HttpInput,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
  label: string,
): Promise<HttpOutcome> {
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  if (!/^https?:\/\//i.test(url)) {
    return {
      output: undefined,
      error: `${label} requires an absolute http(s) "url" in the step input`,
    };
  }
  const method = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
  const useJson = input.json === true;
  let body: string | undefined;
  if (input.body !== undefined) {
    if (useJson || (input.body != null && typeof input.body === 'object')) {
      body = JSON.stringify(input.body);
    } else {
      body = String(input.body);
    }
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: input.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    return {
      output: undefined,
      error: `${label} request failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();
  let output: unknown = text;
  if (useJson || contentType.includes('json')) {
    try {
      output = JSON.parse(text) as unknown;
    } catch {
      // keep the raw text as the output
    }
  }

  if (!response.ok) {
    return {
      output,
      error: `HTTP ${response.status} ${response.statusText}`,
    };
  }
  return { output };
}

async function executeHttp(
  ctx: WorkflowExecutionContext,
  fetchImpl: typeof fetch,
): Promise<StepResult> {
  const input = (ctx.step.input ?? {}) as HttpInput;
  const outcome = await performHttp(input, fetchImpl, ctx.signal, 'http step');
  if (outcome.error != null) {
    return {
      ...baseResult(ctx),
      status: 'failed',
      error: outcome.error,
      ...(outcome.output !== undefined ? { output: outcome.output } : {}),
    };
  }
  return { ...baseResult(ctx), output: outcome.output };
}

function executeTransform(ctx: WorkflowExecutionContext): StepResult {
  const input = (ctx.step.input ?? {}) as {
    set?: Record<string, unknown>;
    result?: unknown;
  };
  if (input.set != null && typeof input.set === 'object') {
    Object.assign(ctx.variables, input.set);
  }
  const output = input.result !== undefined ? input.result : { ...ctx.variables };
  return { ...baseResult(ctx), output };
}

function executeBranch(ctx: WorkflowExecutionContext): StepResult {
  const input = (ctx.step.input ?? {}) as {
    variable?: unknown;
    equals?: unknown;
  };
  const variable = typeof input.variable === 'string' ? input.variable : '';
  const expected = input.equals === undefined ? true : input.equals;
  const actual = variable !== '' ? ctx.variables[variable] : undefined;
  const edge = deepEqual(actual, expected) ? 'then' : 'else';
  return { ...baseResult(ctx), branch: edge, output: { variable, edge } };
}

async function executeHandler(
  ctx: WorkflowExecutionContext,
  handler: WorkflowStepHandler,
  input: unknown,
): Promise<StepResult> {
  try {
    const output = await handler(input, ctx);
    return { ...baseResult(ctx), output };
  } catch (error) {
    if (ctx.signal.aborted) {
      throw error;
    }
    return {
      ...baseResult(ctx),
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function createLocalWorkflowExecutor(
  options: LocalWorkflowExecutorOptions = {},
): WorkflowExecutor {
  const fetchImpl = options.fetchImpl ?? fetch;
  const tools = { ...createDefaultTools(fetchImpl), ...options.tools };
  const customHandlers = { ...defaultCustomHandlers, ...options.customHandlers };
  return {
    async execute(context: WorkflowExecutionContext): Promise<StepResult> {
      switch (context.step.type) {
        case 'http':
          return executeHttp(context, fetchImpl);
        case 'transform':
          return executeTransform(context);
        case 'branch':
          return executeBranch(context);
        case 'delay':
          // The engine handles delay natively before reaching the executor.
          return baseResult(context);
        case 'tool':
        case 'custom': {
          const isTool = context.step.type === 'tool';
          const input = (context.step.input ?? {}) as Record<string, unknown>;
          const key = isTool ? input.name : input.handler;
          const label = isTool ? 'tool' : 'custom';
          if (typeof key !== 'string' || key.trim() === '') {
            return {
              ...baseResult(context),
              status: 'failed',
              error: `${label} step requires a "${isTool ? 'name' : 'handler'}" string in the step input`,
            };
          }
          const handler = isTool ? tools[key] : customHandlers[key];
          if (!handler) {
            return {
              ...baseResult(context),
              status: 'failed',
              error: `${isTool ? 'Unknown tool' : 'Unknown custom handler'} "${key}"`,
            };
          }
          const payload = isTool
            ? (input.args ?? input.input ?? {})
            : (input.input ?? input.args ?? {});
          return executeHandler(context, handler, payload);
        }
        default:
          return {
            ...baseResult(context),
            status: 'failed',
            error: `Unsupported step type "${String(context.step.type)}"`,
          };
      }
    },
  };
}
