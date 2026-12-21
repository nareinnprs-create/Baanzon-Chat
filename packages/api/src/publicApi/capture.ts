import type { Request, Response } from 'express';
import type { CompletionResult } from './batches';

/**
 * Minimal Express-compatible response used to run the chat-completions handler
 * inside the batch processor and capture its JSON result.
 */
export function createCaptureResponse(): {
  res: Response;
  result: Promise<CompletionResult>;
} {
  let resolveResult!: (value: CompletionResult) => void;
  const result = new Promise<CompletionResult>((resolve) => {
    resolveResult = resolve;
  });
  let statusCode = 200;
  let settled = false;
  const headers: Record<string, string> = {};
  const chunks: string[] = [];
  const listeners: Record<string, Array<(...args: unknown[]) => void>> = {};

  const finish = (body: Record<string, unknown>) => {
    if (settled) {
      return;
    }
    settled = true;
    resolveResult({ statusCode, body });
  };

  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return res;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    removeHeader(name: string) {
      delete headers[name.toLowerCase()];
    },
    flushHeaders() {
      res.headersSent = true;
    },
    json(body: unknown) {
      res.headersSent = true;
      res.writableEnded = true;
      finish((body ?? {}) as Record<string, unknown>);
      return res;
    },
    send(body: unknown) {
      res.headersSent = true;
      res.writableEnded = true;
      if (typeof body === 'string') {
        try {
          finish(JSON.parse(body) as Record<string, unknown>);
        } catch {
          finish({ text: body });
        }
      } else {
        finish((body ?? {}) as Record<string, unknown>);
      }
      return res;
    },
    write(chunk: string | Buffer) {
      res.headersSent = true;
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk != null) {
        chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      }
      res.headersSent = true;
      res.writableEnded = true;
      const raw = chunks.join('');
      if (raw.trim().startsWith('{')) {
        try {
          finish(JSON.parse(raw) as Record<string, unknown>);
          return res;
        } catch {
          // fall through to SSE/text handling
        }
      }
      finish({ text: raw });
      return res;
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners[event] = listeners[event] ?? [];
      listeners[event].push(listener);
      return res;
    },
    once(event: string, listener: (...args: unknown[]) => void) {
      return res.on(event, listener);
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      listeners[event] = (listeners[event] ?? []).filter((item) => item !== listener);
      return res;
    },
    emit(event: string, ...args: unknown[]) {
      const handlers = listeners[event] ?? [];
      if (handlers.length === 0) {
        return false;
      }
      for (const handler of [...handlers]) {
        handler(...args);
      }
      return true;
    },
  };

  return { res: res as unknown as Response, result };
}

export function createCaptureRequest(params: {
  body: Record<string, unknown>;
  user: Record<string, unknown>;
  config?: unknown;
  requestId?: string;
}): Request {
  const listeners: Record<string, Array<() => void>> = {};
  const req = {
    body: params.body,
    user: params.user,
    config: params.config,
    requestId: params.requestId,
    headers: {},
    params: {},
    query: {},
    method: 'POST',
    url: '/v1/chat/completions',
    on(event: string, listener: () => void) {
      listeners[event] = listeners[event] ?? [];
      listeners[event].push(listener);
      return req;
    },
    once(event: string, listener: () => void) {
      return req.on(event, listener);
    },
    off() {
      return req;
    },
  };
  return req as unknown as Request;
}
