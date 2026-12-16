import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Password protection for shared links.
 *
 * scrypt with a per-link random salt, encoded as `scrypt$<saltHex>$<hashHex>`.
 * The stored value never leaves the server: the list projection turns it into a
 * `passwordProtected` boolean.
 */

const KEY_LENGTH = 32;
const SCHEME = 'scrypt';

export function hashSharePassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${SCHEME}$${salt}$${hash}`;
}

export function verifySharePassword(password: string, stored: string | undefined): boolean {
  if (!stored || typeof password !== 'string' || password.length === 0) {
    return false;
  }
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== SCHEME || !salt || !hash) {
    return false;
  }
  try {
    const candidate = scryptSync(password, salt, KEY_LENGTH);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}
