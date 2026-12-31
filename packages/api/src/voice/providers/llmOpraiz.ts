/**
 * Streaming chat-completions client for the Opraiz (Cloudflare) endpoint —
 * the same OpenAI-compatible base text chat already uses. Resolves with the
 * full reply; on caller abort it resolves with whatever streamed so far so an
 * interrupted turn can still be persisted truncated. A timeout or upstream
 * failure throws a clean VoiceProviderError carrying `partial`.
 */
import { linkAbortSignal, VoiceProviderError } from './liveness';

export interface VoiceChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function streamChat(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: VoiceChatMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  /** Total deadline for the whole stream (default 45s). */
  timeoutMs?: number;
  onDelta: (text: string) => void;
}): Promise<string> {
  const base = opts.baseUrl.replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const link = linkAbortSignal(timeoutMs, opts.signal);
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        temperature: opts.temperature ?? 0.7,
        max_tokens: opts.maxTokens ?? 300,
      }),
      signal: link.signal,
    });
  } catch (err) {
    link.cleanup();
    if (opts.signal?.aborted) {
      return '';
    }
    if (link.timedOut()) {
      throw new VoiceProviderError('timeout', `voice llm timed out after ${timeoutMs}ms`, {
        partial: '',
      });
    }
    throw new VoiceProviderError('network', (err as Error)?.message || 'voice llm request failed', {
      partial: '',
    });
  }
  if (!res.ok || !res.body) {
    link.cleanup();
    throw new VoiceProviderError('http', `voice llm request failed: ${res.status}`, {
      status: res.status,
    });
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  // SSE frames: lines of "data: <json>". Non-JSON payloads (the stream
  // terminator sentinel, comments, blanks) carry no delta and are skipped.
  const absorb = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) {
      return;
    }
    const payload = trimmed.slice(5).trim();
    if (!payload) {
      return;
    }
    let parsed: {
      choices?: Array<{ delta?: { content?: string } }>;
    };
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = parsed.choices?.[0]?.delta?.content;
    if (delta) {
      full += delta;
      opts.onDelta(delta);
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        absorb(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    }
    absorb(buf);
    return full;
  } catch (err) {
    if (opts.signal?.aborted) {
      return full;
    }
    if (link.timedOut()) {
      throw new VoiceProviderError('timeout', `voice llm timed out after ${timeoutMs}ms`, {
        partial: full,
      });
    }
    throw new VoiceProviderError('network', (err as Error)?.message || 'voice llm stream failed', {
      partial: full,
    });
  } finally {
    link.cleanup();
  }
}
