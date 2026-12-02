import { MASTER_KEY_BYTES, openRecord, parseMasterKey, sealRecord } from './crypto';

describe('telemetry record sealing', () => {
  const masterKey = Buffer.alloc(MASTER_KEY_BYTES, 7);

  it('round-trips a payload', () => {
    const sealed = sealRecord('{"prompt":"hello"}', masterKey);
    expect(openRecord(sealed, masterKey).toString('utf8')).toBe('{"prompt":"hello"}');
  });

  it('uses a distinct data key per record', () => {
    const a = sealRecord('same text', masterKey);
    const b = sealRecord('same text', masterKey);
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects a tampered ciphertext', () => {
    const sealed = sealRecord('hello', masterKey);
    const bytes = Buffer.from(sealed.ciphertext, 'base64');
    bytes[0] ^= 0xff;
    expect(() =>
      openRecord({ ...sealed, ciphertext: bytes.toString('base64') }, masterKey),
    ).toThrow();
  });

  it('rejects a tampered wrapped key', () => {
    const sealed = sealRecord('hello', masterKey);
    const bytes = Buffer.from(sealed.wrappedKey, 'base64');
    bytes[0] ^= 0xff;
    expect(() =>
      openRecord({ ...sealed, wrappedKey: bytes.toString('base64') }, masterKey),
    ).toThrow();
  });

  it('rejects the wrong master key', () => {
    const sealed = sealRecord('hello', masterKey);
    expect(() => openRecord(sealed, Buffer.alloc(MASTER_KEY_BYTES, 9))).toThrow();
  });

  it('refuses a short master key instead of encrypting under it', () => {
    expect(() => sealRecord('hello', Buffer.alloc(16, 1))).toThrow(/32 bytes/);
  });
});

describe('parseMasterKey', () => {
  it('accepts 64 hex characters', () => {
    const hex = 'a'.repeat(64);
    expect(parseMasterKey(hex).length).toBe(MASTER_KEY_BYTES);
  });

  it('accepts base64', () => {
    const b64 = Buffer.alloc(MASTER_KEY_BYTES, 3).toString('base64');
    expect(parseMasterKey(b64).length).toBe(MASTER_KEY_BYTES);
  });

  it('throws when the variable is missing', () => {
    expect(() => parseMasterKey(undefined)).toThrow(/not set/);
    expect(() => parseMasterKey('')).toThrow(/not set/);
  });

  it('throws when the decoded key is the wrong length', () => {
    expect(() => parseMasterKey('abcd')).toThrow(/must decode to 32 bytes/);
  });
});
