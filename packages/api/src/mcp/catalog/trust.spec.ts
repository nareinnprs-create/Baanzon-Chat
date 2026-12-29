import {
  evaluateRemoteMcpConfig,
  isRemoteMcpConfig,
  normalizeAllowedRemoteHosts,
  resolveMcpCatalogTrustPolicy,
} from './trust';

const DEFAULT_HOSTS = ['api.githubcopilot.com', 'mcp.notion.com'];

describe('resolveMcpCatalogTrustPolicy', () => {
  it('is disabled by default so existing deployments are unchanged', () => {
    expect(resolveMcpCatalogTrustPolicy({}, DEFAULT_HOSTS)).toEqual({
      enforce: false,
      allowedRemoteHosts: ['api.githubcopilot.com', 'mcp.notion.com'],
    });
  });

  it('enforces by default in production unless explicitly disabled', () => {
    expect(resolveMcpCatalogTrustPolicy({ NODE_ENV: 'production' }, DEFAULT_HOSTS)).toEqual({
      enforce: true,
      allowedRemoteHosts: DEFAULT_HOSTS,
    });
    expect(
      resolveMcpCatalogTrustPolicy(
        { NODE_ENV: 'production', MCP_CATALOG_REMOTE_TRUST_POLICY: 'off' },
        DEFAULT_HOSTS,
      ).enforce,
    ).toBe(false);
  });

  it('enforces on explicit values and uses catalog hosts as the default allowlist', () => {
    for (const value of ['enforce', 'STRICT', 'true', '1', 'on']) {
      const policy = resolveMcpCatalogTrustPolicy(
        { MCP_CATALOG_REMOTE_TRUST_POLICY: value },
        DEFAULT_HOSTS,
      );
      expect(policy.enforce).toBe(true);
      expect(policy.allowedRemoteHosts).toEqual(DEFAULT_HOSTS);
    }
  });

  it('fails closed when the allowlist is explicitly empty', () => {
    const policy = resolveMcpCatalogTrustPolicy(
      { MCP_CATALOG_REMOTE_TRUST_POLICY: 'enforce', MCP_CATALOG_ALLOWED_REMOTE_HOSTS: '' },
      DEFAULT_HOSTS,
    );
    expect(policy.allowedRemoteHosts).toEqual([]);
    expect(
      evaluateRemoteMcpConfig(
        { type: 'streamable-http', url: 'https://mcp.notion.com/mcp' },
        policy,
      ),
    ).toEqual({ allowed: false, reason: 'host_not_allowed' });
  });

  it('parses custom hosts, wildcards and drops malformed entries', () => {
    expect(
      resolveMcpCatalogTrustPolicy({
        MCP_CATALOG_REMOTE_TRUST_POLICY: 'on',
        MCP_CATALOG_ALLOWED_REMOTE_HOSTS:
          ' MCP.Example.com, *.trusted.example, bad host, https://nope.test ',
      }).allowedRemoteHosts,
    ).toEqual(['mcp.example.com', '*.trusted.example']);
    expect(normalizeAllowedRemoteHosts(['', '..', '*.*.example'])).toEqual([]);
  });
});

describe('evaluateRemoteMcpConfig', () => {
  const policy = resolveMcpCatalogTrustPolicy(
    {
      MCP_CATALOG_REMOTE_TRUST_POLICY: 'enforce',
      MCP_CATALOG_ALLOWED_REMOTE_HOSTS: 'mcp.notion.com,*.trusted.example',
    },
    DEFAULT_HOSTS,
  );

  it('identifies remote configs by URL or transport', () => {
    expect(isRemoteMcpConfig({ type: 'streamable-http', url: 'https://mcp.notion.com/mcp' })).toBe(
      true,
    );
    expect(isRemoteMcpConfig({ type: 'sse' })).toBe(true);
    expect(isRemoteMcpConfig({ type: 'stdio', command: 'npx', args: ['-y', 'pkg'] })).toBe(false);
    expect(isRemoteMcpConfig({ type: 'stdio', url: 'https://mcp.notion.com/mcp' })).toBe(true);
    expect(isRemoteMcpConfig(null)).toBe(false);
  });

  it('allows only https URLs on allowlisted hosts (including wildcard subdomains)', () => {
    expect(
      evaluateRemoteMcpConfig(
        { type: 'streamable-http', url: 'https://mcp.notion.com/mcp' },
        policy,
      ),
    ).toEqual({ allowed: true });
    expect(
      evaluateRemoteMcpConfig(
        { type: 'streamable-http', url: 'https://api.trusted.example/mcp' },
        policy,
      ),
    ).toEqual({ allowed: true });
    expect(
      evaluateRemoteMcpConfig(
        { type: 'streamable-http', url: 'https://trusted.example/mcp' },
        policy,
      ),
    ).toEqual({ allowed: false, reason: 'host_not_allowed' });
    expect(
      evaluateRemoteMcpConfig({ type: 'streamable-http', url: 'https://evil.example/mcp' }, policy),
    ).toEqual({ allowed: false, reason: 'host_not_allowed' });
  });

  it('rejects http, missing URLs, credentials and lookalike hosts', () => {
    expect(
      evaluateRemoteMcpConfig({ type: 'sse', url: 'http://mcp.notion.com/mcp' }, policy),
    ).toEqual({ allowed: false, reason: 'insecure_url' });
    expect(evaluateRemoteMcpConfig({ type: 'sse' }, policy)).toEqual({
      allowed: false,
      reason: 'missing_url',
    });
    expect(evaluateRemoteMcpConfig({ type: 'sse', url: 'not a url' }, policy)).toEqual({
      allowed: false,
      reason: 'invalid_url',
    });
    expect(
      evaluateRemoteMcpConfig({ type: 'sse', url: 'https://user:pass@mcp.notion.com/mcp' }, policy),
    ).toEqual({ allowed: false, reason: 'credentials_in_url' });
    expect(
      evaluateRemoteMcpConfig(
        { type: 'sse', url: 'https://mcp.notion.com.evil.example/mcp' },
        policy,
      ),
    ).toEqual({ allowed: false, reason: 'host_not_allowed' });
  });

  it('is a no-op when the policy is disabled and allows local stdio configs', () => {
    const disabled = resolveMcpCatalogTrustPolicy({}, DEFAULT_HOSTS);
    expect(
      evaluateRemoteMcpConfig(
        { type: 'streamable-http', url: 'https://evil.example/mcp' },
        disabled,
      ),
    ).toEqual({ allowed: true });
    expect(evaluateRemoteMcpConfig({ type: 'stdio', command: 'npx' }, policy)).toEqual({
      allowed: true,
    });
  });
});
