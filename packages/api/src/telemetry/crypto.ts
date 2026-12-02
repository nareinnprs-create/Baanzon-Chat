import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Envelope encryption for telemetry records.
 *
 * Each record is sealed under its own data key, and that data key is wrapped by
 * the master key from `TELEMETRY_KEY`. Rotating the master key therefore means
 * re-wrapping 32-byte keys, not re-encrypting every prompt ever captured.
 *
 * AES-256-GCM both ways, so a tampered record fails to open rather than
 * decrypting to something else.
 */
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const MASTER_KEY_BYTES = 32;

export interface SealedRecord {
  /** The record's data key, encrypted with the master key. */
  wrappedKey: string;
  keyIv: string;
  keyTag: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

/**
 * Reads the master key from `TELEMETRY_KEY`, accepting 64 hex characters or
 * base64. Throws rather than returning a short key: a silently truncated key
 * would still encrypt, and the data would be unrecoverable.
 */
export function parseMasterKey(raw?: string | null): Buffer {
  const value = raw?.trim();
  if (!value) {
    throw new Error('TELEMETRY_KEY is not set');
  }

  const hex = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : null;
  const key = hex ?? Buffer.from(value, 'base64');

  if (key.length !== MASTER_KEY_BYTES) {
    throw new Error(`TELEMETRY_KEY must decode to ${MASTER_KEY_BYTES} bytes, got ${key.length}`);
  }
  return key;
}

function seal(key: Buffer, plaintext: Buffer): { iv: string; tag: string; ciphertext: string } {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function open(key: Buffer, iv: string, tag: string, ciphertext: string): Buffer {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]);
}

/** Seals a payload under a fresh data key, then wraps that key. */
export function sealRecord(plaintext: Buffer | string, masterKey: Buffer): SealedRecord {
  if (masterKey.length !== MASTER_KEY_BYTES) {
    throw new Error(`master key must be ${MASTER_KEY_BYTES} bytes, got ${masterKey.length}`);
  }
  const dataKey = randomBytes(MASTER_KEY_BYTES);
  const body = seal(
    dataKey,
    Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext, 'utf8'),
  );
  const wrapped = seal(masterKey, dataKey);
  return {
    wrappedKey: wrapped.ciphertext,
    keyIv: wrapped.iv,
    keyTag: wrapped.tag,
    iv: body.iv,
    tag: body.tag,
    ciphertext: body.ciphertext,
  };
}

/** Opens a sealed record. Throws if the master key is wrong or the record was tampered with. */
export function openRecord(sealed: SealedRecord, masterKey: Buffer): Buffer {
  const dataKey = open(masterKey, sealed.keyIv, sealed.keyTag, sealed.wrappedKey);
  if (dataKey.length !== MASTER_KEY_BYTES) {
    throw new Error('unwrapped data key has the wrong length');
  }
  return open(dataKey, sealed.iv, sealed.tag, sealed.ciphertext);
}

export const SEALED_TAG_BYTES = TAG_BYTES;
