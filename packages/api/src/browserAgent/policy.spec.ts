import type { BrowserAgentSettings } from './config';
import { assertActionAllowed, checkUrlPolicy, isOriginAllowed, isPrivateIp } from './policy';
import { BrowserPolicyError } from './errors';

function settings(overrides: Partial<BrowserAgentSettings> = {}): BrowserAgentSettings {
  return {
    enabled: true,
    allowedOrigins: ['https://example.com', 'https://*.docs.example.com'],
    allowPrivateNetwork: false,
    maxSteps: 20,
    stepTimeoutMs: 15000,
    runTimeoutMs: 120000,
    maxOutputChars: 20000,
    screenshotDir: '/tmp/browser-agent',
    headless: true,
    ...overrides,
  };
}

const publicLookup = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }]);

describe('browser agent SSRF policy', () => {
  beforeEach(() => {
    publicLookup.mockClear();
  });

  it('classifies private, loopback, link-local and reserved IPv4/IPv6 addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.5',
      '172.31.255.255',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '198.18.0.1',
      '192.0.2.10',
    ]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
    for (const ip of [
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      '64:ff9b::a00:1',
      '2002:7f00:1::',
      '2001:db8::1',
    ]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
    expect(isPrivateIp('93.184.216.34')).toBe(false);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
  });

  it('matches exact origins and subdomain wildcards with protocol/port checks', () => {
    const allow = ['https://example.com', 'https://*.docs.example.com', 'http://localhost:3000'];
    expect(isOriginAllowed(new URL('https://example.com/path'), allow)).toBe(true);
    expect(isOriginAllowed(new URL('http://example.com'), allow)).toBe(false);
    expect(isOriginAllowed(new URL('https://example.com:8443'), allow)).toBe(false);
    expect(isOriginAllowed(new URL('https://api.docs.example.com/x'), allow)).toBe(true);
    expect(isOriginAllowed(new URL('https://docs.example.com'), allow)).toBe(true);
    expect(isOriginAllowed(new URL('https://evil-example.com'), allow)).toBe(false);
    expect(isOriginAllowed(new URL('http://localhost:3000/'), allow)).toBe(true);
    expect(isOriginAllowed(new URL('http://localhost:3001/'), allow)).toBe(false);
    expect(isOriginAllowed(new URL('https://example.com'), [])).toBe(false);
  });

  it('denies origins outside the allowlist before any DNS lookup', async () => {
    const result = await checkUrlPolicy('https://evil.test/page', settings(), {
      lookup: publicLookup,
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe('origin_not_allowed');
    }
    expect(publicLookup).not.toHaveBeenCalled();
  });

  it('allows an allowlisted public origin whose DNS resolves publicly', async () => {
    const result = await checkUrlPolicy('https://example.com/page', settings(), {
      lookup: publicLookup,
    });
    expect(result).toEqual({ allowed: true, url: 'https://example.com/page' });
    expect(publicLookup).toHaveBeenCalledWith('example.com');
  });

  it('blocks an allowlisted hostname that resolves to a private address by default', async () => {
    const lookup = jest.fn(async () => [{ address: '10.0.0.5', family: 4 }]);
    const result = await checkUrlPolicy('https://example.com/', settings(), { lookup });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe('private_network_blocked');
    }
  });

  it('blocks private IP literals and localhost unless allowPrivateNetwork is enabled', async () => {
    const privateSettings = settings({
      allowedOrigins: ['http://127.0.0.1:4000', 'http://localhost:4000'],
    });
    const literal = await checkUrlPolicy('http://127.0.0.1:4000/', privateSettings);
    expect(literal.allowed).toBe(false);
    if (!literal.allowed) {
      expect(literal.code).toBe('private_network_blocked');
    }
    const local = await checkUrlPolicy('http://localhost:4000/', privateSettings);
    expect(local.allowed).toBe(false);

    const allowed = settings({
      allowedOrigins: ['http://127.0.0.1:4000', 'http://localhost:4000'],
      allowPrivateNetwork: true,
    });
    expect(await checkUrlPolicy('http://127.0.0.1:4000/', allowed)).toEqual({
      allowed: true,
      url: 'http://127.0.0.1:4000/',
    });
    expect(await checkUrlPolicy('http://localhost:4000/', allowed)).toEqual({
      allowed: true,
      url: 'http://localhost:4000/',
    });
  });

  it('allows private DNS results only when allowPrivateNetwork is explicitly true', async () => {
    const lookup = jest.fn(async () => [{ address: '192.168.10.20', family: 4 }]);
    const result = await checkUrlPolicy(
      'https://example.com/',
      settings({ allowPrivateNetwork: true }),
      { lookup },
    );
    expect(result.allowed).toBe(true);
  });

  it('rejects non-http protocols, embedded credentials, invalid URLs and DNS failures', async () => {
    const fileResult = await checkUrlPolicy('file:///etc/passwd', settings());
    expect(fileResult.allowed).toBe(false);
    if (!fileResult.allowed) {
      expect(fileResult.code).toBe('protocol_not_allowed');
    }
    const dataResult = await checkUrlPolicy('data:text/html,hi', settings());
    expect(dataResult.allowed).toBe(false);
    if (!dataResult.allowed) {
      expect(dataResult.code).toBe('protocol_not_allowed');
    }
    const creds = await checkUrlPolicy('https://user:pass@example.com/', settings());
    expect(creds.allowed).toBe(false);
    if (!creds.allowed) {
      expect(creds.code).toBe('credentials_not_allowed');
    }
    const invalid = await checkUrlPolicy('not a url', settings());
    expect(invalid.allowed).toBe(false);
    if (!invalid.allowed) {
      expect(invalid.code).toBe('invalid_url');
    }
    const failingLookup = jest.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    const dnsFailure = await checkUrlPolicy('https://example.com/', settings(), {
      lookup: failingLookup,
    });
    expect(dnsFailure.allowed).toBe(false);
    if (!dnsFailure.allowed) {
      expect(dnsFailure.code).toBe('dns_failed');
    }
  });

  it('assertActionAllowed throws BrowserPolicyError for blocked navigate/openTab URLs', async () => {
    await expect(
      assertActionAllowed({ type: 'navigate', url: 'https://evil.test/' }, settings()),
    ).rejects.toBeInstanceOf(BrowserPolicyError);
    await expect(
      assertActionAllowed({ type: 'openTab', url: 'http://127.0.0.1/' }, settings()),
    ).rejects.toBeInstanceOf(BrowserPolicyError);
    await expect(
      assertActionAllowed({ type: 'click', selector: '#go' }, settings()),
    ).resolves.toBeUndefined();
  });
});
