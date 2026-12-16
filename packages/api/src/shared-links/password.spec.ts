import { hashSharePassword, verifySharePassword } from './password';

describe('share passwords', () => {
  it('verifies the password it hashed', () => {
    const stored = hashSharePassword('open-sesame');
    expect(verifySharePassword('open-sesame', stored)).toBe(true);
  });

  it('rejects a different password', () => {
    const stored = hashSharePassword('open-sesame');
    expect(verifySharePassword('open-sesamf', stored)).toBe(false);
  });

  it('salts every hash, so the same password never stores the same string twice', () => {
    expect(hashSharePassword('same')).not.toBe(hashSharePassword('same'));
  });

  it('refuses a malformed stored value and an empty password', () => {
    expect(verifySharePassword('x', undefined)).toBe(false);
    expect(verifySharePassword('x', 'not-a-hash')).toBe(false);
    expect(verifySharePassword('', hashSharePassword('x'))).toBe(false);
  });
});
