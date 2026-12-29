export interface ChatFirstActionContext {
  userId: string;
  req?: Record<string, unknown>;
  body?: Record<string, unknown>;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

export interface ChatFirstActionResult {
  ok?: boolean;
  title?: string;
  summary: string;
  data?: Record<string, unknown>;
  url?: string;
  code?: string;
  error?: string;
  clientAction?: { type: string; [key: string]: unknown };
  oauth_url?: string;
  oauthUrl?: string;
  action?: string;
  serverName?: string;
  toolName?: string;
}

export type ChatFirstActionHandler = (
  input: Record<string, unknown>,
  ctx: ChatFirstActionContext,
) => Promise<ChatFirstActionResult>;

export type ChatFirstActionHandlerMap = Record<string, ChatFirstActionHandler>;
