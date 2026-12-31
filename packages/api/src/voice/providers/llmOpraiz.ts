/**
 * Streaming chat-completions client for the Opraiz (Cloudflare) endpoint —
 * the same OpenAI-compatible base text chat already uses. Resolves with the
 * full reply; on caller abort it resolves with whatever streamed so far so an
 * interrupted turn can still be persisted truncated. A timeout or upstream
 * failure throws a clean VoiceProviderError carrying `partial`.
 */
import { linkAbortSignal, VoiceProviderError } from './liveness';

export interface VoiceChatToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface VoiceChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: VoiceChatToolCall[];
  tool_call_id?: string;
}

export interface VoiceChatTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export async function streamChat(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: VoiceChatMessage[];
  tools?: VoiceChatTool[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  /** Total deadline for the whole stream (default 45s). */
  timeoutMs?: number;
  onDelta: (text: string) => void;
  /** Called once at normal stream end with assembled tool calls, if any. */
  onToolCalls?: (calls: VoiceChatToolCall[]) => void;
}): Promise<string> {
  const base = opts.baseUrl.replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const link = linkAbortSignal(timeoutMs, opts.signal);
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
    temperature: opts.temperature ?? 0.7,
    max_tokens: opts.maxTokens ?? 300,
  };
  if (opts.tools?.length) {
    body.tools = opts.tools;
  }
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify(body),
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
  const toolAcc: Array<VoiceChatToolCall | undefined> = [];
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
      choices?: Array<{
        delta?: {
          content?: string;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            type?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = parsed.choices?.[0]?.delta;
    if (delta?.content) {
      full += delta.content;
      opts.onDelta(delta.content);
    }
    if (Array.isArray(delta?.tool_calls)) {
      for (const part of delta.tool_calls) {
        const index = typeof part.index === 'number' ? part.index : toolAcc.length;
        const entry =
          toolAcc[index] ??
          (toolAcc[index] = { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (part.id) {
          entry.id = part.id;
        }
        if (part.function?.name) {
          entry.function.name += part.function.name;
        }
        if (part.function?.arguments) {
          entry.function.arguments += part.function.arguments;
        }
      }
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
    const toolCalls = toolAcc.filter((call): call is VoiceChatToolCall => Boolean(call));
    if (toolCalls.length > 0 && !opts.signal?.aborted) {
      opts.onToolCalls?.(toolCalls);
    }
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
