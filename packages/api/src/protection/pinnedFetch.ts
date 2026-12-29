import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

/**
 * Minimal fetch-compatible HTTP client that connects to a pre-validated IP
 * address (custom DNS lookup) instead of resolving the hostname again. This
 * closes the DNS-rebinding TOCTOU gap between SSRF validation and the request.
 */
export interface PinnedAddress {
  address: string;
  family?: number;
}

type LookupCallback = (...args: unknown[]) => void;

export type PinnedLookup = (
  hostname: string,
  options: { all?: boolean } | LookupCallback,
  callback?: LookupCallback,
) => void;

export function createPinnedLookup(addresses: PinnedAddress[]): PinnedLookup {
  const first = addresses?.[0];
  if (!first || typeof first.address !== 'string' || first.address.length === 0) {
    throw new Error('No pinned address available');
  }
  const family = first.family ?? (isIP(first.address) === 6 ? 6 : 4);
  return (_hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts: { all?: boolean } = typeof options === 'function' ? {} : (options ?? {});
    if (typeof cb !== 'function') return;
    if (opts.all) {
      cb(null, [{ address: first.address, family }]);
      return;
    }
    cb(null, first.address, family);
  };
}

export interface PinnedFetchInit {
  method?: string;
  headers?: Record<string, string> | Headers;
  body?: string | Uint8Array | ArrayBuffer | null;
  signal?: AbortSignal;
}

function normalizeHeaders(input: PinnedFetchInit['headers']): Record<string, string> {
  const headers: Record<string, string> = {};
  if (input instanceof Headers) {
    input.forEach((value, key) => {
      headers[key] = value;
    });
  } else if (input != null) {
    Object.assign(headers, input);
  }
  return headers;
}

function normalizeBody(body: PinnedFetchInit['body']): Buffer | undefined {
  if (body == null) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  return Buffer.from(String(body), 'utf8');
}

export function fetchWithPinnedDns(
  rawUrl: string,
  init: PinnedFetchInit,
  addresses: PinnedAddress[],
): Promise<Response> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch (error) {
      reject(error);
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      reject(new Error('Unsupported protocol'));
      return;
    }
    let lookup: PinnedLookup;
    try {
      lookup = createPinnedLookup(addresses);
    } catch (error) {
      reject(error);
      return;
    }
    const headers = normalizeHeaders(init.headers);
    const body = normalizeBody(init.body);
    if (
      body != null &&
      !Object.keys(headers).some((key) => key.toLowerCase() === 'content-length')
    ) {
      headers['Content-Length'] = String(body.byteLength);
    }
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request(
      url,
      {
        method: init.method ?? 'GET',
        headers,
        lookup,
        signal: init.signal,
        agent: false,
      } as http.RequestOptions,
      (res) => {
        const responseHeaders = new Headers();
        const raw = res.rawHeaders ?? [];
        for (let index = 0; index < raw.length; index += 2) {
          try {
            responseHeaders.append(raw[index], raw[index + 1]);
          } catch {
            // Ignore malformed upstream headers.
          }
        }
        const status = res.statusCode ?? 500;
        const noBody = status === 101 || status === 204 || status === 304;
        if (noBody) {
          res.resume();
        }
        try {
          const stream = noBody
            ? null
            : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>);
          resolve(
            new Response(stream, {
              status,
              statusText: res.statusMessage ?? '',
              headers: responseHeaders,
            }),
          );
        } catch (error) {
          res.destroy();
          reject(error);
        }
      },
    );
    request.on('error', reject);
    if (body != null) {
      request.write(body);
    }
    request.end();
  });
}
