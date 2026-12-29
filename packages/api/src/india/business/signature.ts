import { createHmac, timingSafeEqual } from 'crypto';

/**
 * HMAC-SHA256 helpers for the India business webhook/signing seams. The secret
 * is always supplied by the caller from deployment configuration; an empty
 * secret never verifies.
 */
export function signHmacPayload(payload: string, secret: string): string {
  if (!secret) {
    throw new Error('HMAC secret is required');
  }
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function normalizeSignature(signature: unknown): string {
  const value = typeof signature === 'string' ? signature.trim() : '';
  return value.startsWith('sha256=') ? value.slice('sha256='.length) : value;
}

export function verifyHmacSignature(payload: string, signature: unknown, secret: string): boolean {
  if (!secret || typeof payload !== 'string') {
    return false;
  }
  const provided = normalizeSignature(signature);
  if (!provided) {
    return false;
  }
  let expected: string;
  try {
    expected = signHmacPayload(payload, secret);
  } catch {
    return false;
  }
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const providedBuffer = Buffer.from(provided.toLowerCase(), 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) {
    return false;
  }
  return timingSafeEqual(expectedBuffer, providedBuffer);
}
