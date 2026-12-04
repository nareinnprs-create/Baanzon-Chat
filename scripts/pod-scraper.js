/**
 * Minimal fastCRW-compatible scraper for the pod (127.0.0.1:3999).
 *
 * `webSearch.scraperProvider: crw` points here, but nothing was ever running, so
 * every page scrape failed with a connection error and search results arrived
 * with no content - only snippets. This implements the contract the agents
 * package calls: POST /v1/scrape { url } -> { success, data: { markdown } }.
 *
 * No dependencies: fetch, DNS check, tag strip. The guards are the point, since
 * this fetches arbitrary URLs supplied by a model:
 *   - http/https only
 *   - resolved IPs must be public (no loopback, link-local, RFC1918, ULA)
 *   - response size and time capped
 *   - redirects followed but re-checked against the same rules
 */
'use strict';

const http = require('http');
const dns = require('dns').promises;
const net = require('net');

const PORT = Number(process.env.CRW_PORT || 3999);
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 3;

function isPublicIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return false;
  if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return false;
  if (lower.startsWith('::ffff:')) return isPublicIp(lower.slice(7));
  return true;
}

async function assertPublicUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('only http and https are allowed');
  }
  const records = await dns.lookup(url.hostname, { all: true });
  if (records.length === 0) {
    throw new Error('host did not resolve');
  }
  for (const record of records) {
    if (!isPublicIp(record.address)) {
      throw new Error('refusing to fetch a private address');
    }
  }
  return url;
}

/** Crude but adequate: drop script/style/noscript, then strip tags. */
function toMarkdown(html) {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(stripped)?.[1]?.trim() ?? '';
  const body = stripped
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, markdown: body };
}

async function fetchPage(url, redirects = 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; BaanzonChat/1.0; +https://baanzonchat.opraiz.com)',
        accept: 'text/html,application/xhtml+xml',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || redirects >= MAX_REDIRECTS) {
        throw new Error(`too many redirects (${res.status})`);
      }
      const next = await assertPublicUrl(new URL(location, url).toString());
      return fetchPage(next.toString(), redirects + 1);
    }

    if (!res.ok) {
      throw new Error(`upstream returned ${res.status}`);
    }

    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('text/html') && !type.includes('text/plain')) {
      throw new Error(`unsupported content-type: ${type}`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('empty body');
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer((req, res) => {
  const send = (status, body) => {
    const payload = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(payload);
  };

  if (req.method === 'GET' && req.url === '/health') {
    return send(200, { ok: true });
  }
  if (req.method !== 'POST' || !req.url?.startsWith('/v1/scrape')) {
    return send(404, { success: false, error: 'not found' });
  }

  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 64 * 1024) {
      req.destroy();
    }
  });
  req.on('end', async () => {
    try {
      const body = JSON.parse(raw || '{}');
      if (typeof body.url !== 'string' || body.url.length === 0) {
        return send(400, { success: false, error: 'url is required' });
      }
      const url = await assertPublicUrl(body.url);
      const html = await fetchPage(url.toString());
      const { title, markdown } = toMarkdown(html);
      return send(200, {
        success: true,
        data: {
          markdown,
          metadata: { title, sourceURL: url.toString() },
        },
      });
    } catch (error) {
      return send(200, { success: false, error: String(error && error.message) });
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[scraper] listening on 127.0.0.1:${PORT}`);
});
