/**
 * Queryable dimensions of a telemetry record. Everything that Insights and
 * Pricing aggregate on lives here in the clear; the prompt, response, tool
 * output and attachment metadata live in the sealed payload.
 */
export type TelemetryModule =
  | 'auth'
  | 'chat'
  | 'images'
  | 'research'
  | 'data-lab'
  | 'projects'
  | 'skills'
  | 'agents'
  | 'memory'
  | 'insights'
  | 'search'
  | 'sharing'
  | 'notifications'
  | 'pricing'
  | 'export';

export type TelemetryOutcome = 'start' | 'success' | 'error' | 'cancelled';

export interface ITelemetryEvent {
  schemaVersion: number;
  /** When the turn happened, not when it was written. */
  occurredAt: Date;
  userId: string;
  sessionId?: string;
  conversationId?: string;
  module: TelemetryModule;
  action: string;
  outcome: TelemetryOutcome;
  /** Model id as routed, and the lane it was routed to. */
  model?: string;
  lane?: string;
  tier?: string;
  locale?: string;
  clientVersion?: string;
  deviceClass?: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  /** Metered cost in the platform's own unit, so Pricing and Insights agree. */
  costUnits?: number;
  errorCode?: string;
  /** Envelope-encrypted content: prompt, response, tools, citations, attachments. */
  payload: {
    wrappedKey: string;
    keyIv: string;
    keyTag: string;
    iv: string;
    tag: string;
    ciphertext: string;
  };
  createdAt: Date;
}
