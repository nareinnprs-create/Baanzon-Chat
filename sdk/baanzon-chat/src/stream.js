
import { parseSSEBlocks } from './sse.js';
export async function* streamChat(client, path, body) {
  const r = await client.fetch(client.baseURL + path, { method: 'POST', headers: { Authorization: 'Bearer ' + client.apiKey, 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body) });
  if (!r.ok) { const t = await r.text(); let p = null; try { p = JSON.parse(t); } catch {} throw new Error(p?.error?.message ?? 'Stream failed'); }
  const rd = r.body.getReader(); const dc = new TextDecoder(); let b = '';
  while (true) { const { done, value } = await rd.read(); if (done) break; b += dc.decode(value, { stream: true });
    const p = parseSSEBlocks(b); b = p.rest;
    for (const e of p.events) {
      if (e === '[' + 'DONE' + ']') return;
      yield e;
    }
  }
}
