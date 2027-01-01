import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';

/**
 * Voice auth/context tokens.
 *
 * All tokens are pinned to HS256 and must carry an `exp` claim. A normal app
 * JWT authenticates a realtime session; `scope: 'voice'` marks a short-lived
 * session token minted by POST /api/voice/session-token. Context tokens
 * (`scope: 'voice-context'`) prove a server-issued turn/purpose so HTTP
 * endpoints never trust a client-supplied `purpose` string.
 */
export type VoiceContextPurpose = 'orb' | 'scribe' | 'read-aloud';

export interface VerifiedVoiceToken {
  userId: string;
  exp: number;
  scope?: string;
  pv?: number;
}

export interface VerifiedVoiceContext {
  userId: string;
  purpose: VoiceContextPurpose;
  exp: number;
}

const ALGORITHM = 'HS256' as const;
const CONTEXT_PURPOSES = new Set<VoiceContextPurpose>(['orb', 'scribe', 'read-aloud']);
/** Single orb context TTL shared by /stt, /diya/turn and /voice/live/turn. */
export const ORB_CONTEXT_TTL_SECONDS = 300;
/** Minimum realtime session-token TTL; extended to cover maxSessionMs. */
export const SESSION_TOKEN_MIN_TTL_SECONDS = 120;

/** Session token TTL that survives a full session while revocation stays live. */
export function sessionTokenTtlSeconds(maxSessionMs?: number | null): number {
  const ms =
    typeof maxSessionMs === 'number' && Number.isFinite(maxSessionMs) && maxSessionMs > 0
      ? maxSessionMs
      : 0;
  return Math.max(SESSION_TOKEN_MIN_TTL_SECONDS, Math.ceil(ms / 1000));
}

/** One helper for minting the signed orb context token (undefined when unconfigured). */
export function mintOrbContextToken(opts: {
  userId: string;
  secret?: string | null;
  ttlSeconds?: number;
}): string | undefined {
  if (!opts.secret) {
    return undefined;
  }
  try {
    return signVoiceContextToken({
      userId: opts.userId,
      purpose: 'orb',
      secret: opts.secret,
      ttlSeconds: opts.ttlSeconds ?? ORB_CONTEXT_TTL_SECONDS,
    }).token;
  } catch {
    return undefined;
  }
}

function asRecord(payload: string | JwtPayload): Record<string, unknown> | null {
  return payload != null && typeof payload === 'object'
    ? (payload as Record<string, unknown>)
    : null;
}

export function verifyVoiceToken(
  token: string | undefined | null,
  secret: string | undefined | null,
): VerifiedVoiceToken | null {
  if (!token || !secret) {
    return null;
  }
  try {
    const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
    const record = asRecord(payload);
    if (!record || typeof record.id !== 'string' || !record.id) {
      return null;
    }
    if (typeof record.exp !== 'number') {
      return null;
    }
    if (record.scope != null && record.scope !== 'voice') {
      return null;
    }
    return {
      userId: record.id,
      exp: record.exp,
      ...(typeof record.scope === 'string' ? { scope: record.scope } : {}),
      ...(typeof record.pv === 'number' ? { pv: record.pv } : {}),
    };
  } catch {
    return null;
  }
}

export function signVoiceSessionToken(opts: {
  userId: string;
  secret: string;
  ttlSeconds?: number;
  pv?: number;
  now?: number;
}): { token: string; expiresIn: number; expiresAt: number } {
  const ttlSeconds = Math.max(1, Math.floor(opts.ttlSeconds ?? 120));
  const payload: Record<string, unknown> = { id: opts.userId, scope: 'voice' };
  if (typeof opts.pv === 'number') {
    payload.pv = opts.pv;
  }
  const token = jwt.sign(payload, opts.secret, { algorithm: ALGORITHM, expiresIn: ttlSeconds });
  const nowSec = Math.floor((opts.now ?? Date.now()) / 1000);
  return { token, expiresIn: ttlSeconds, expiresAt: nowSec + ttlSeconds };
}

export function signVoiceContextToken(opts: {
  userId: string;
  purpose: VoiceContextPurpose;
  secret: string;
  ttlSeconds?: number;
}): { token: string; expiresIn: number } {
  const ttlSeconds = Math.max(1, Math.floor(opts.ttlSeconds ?? 60));
  const token = jwt.sign(
    { id: opts.userId, scope: 'voice-context', vctx: opts.purpose },
    opts.secret,
    { algorithm: ALGORITHM, expiresIn: ttlSeconds },
  );
  return { token, expiresIn: ttlSeconds };
}

export function verifyVoiceContextToken(
  token: string | undefined | null,
  secret: string | undefined | null,
  purpose?: VoiceContextPurpose,
): VerifiedVoiceContext | null {
  if (!token || !secret) {
    return null;
  }
  try {
    const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
    const record = asRecord(payload);
    if (!record || typeof record.id !== 'string' || !record.id) {
      return null;
    }
    if (typeof record.exp !== 'number' || record.scope !== 'voice-context') {
      return null;
    }
    const vctx = record.vctx;
    if (typeof vctx !== 'string' || !CONTEXT_PURPOSES.has(vctx as VoiceContextPurpose)) {
      return null;
    }
    if (purpose && vctx !== purpose) {
      return null;
    }
    return { userId: record.id, purpose: vctx as VoiceContextPurpose, exp: record.exp };
  } catch {
    return null;
  }
}
