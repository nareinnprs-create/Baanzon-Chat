import type { DomainVerification } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import type { DnsTxtResolver } from './domains';
import {
  createDomainHandlers,
  expectedDnsRecord,
  isValidDomain,
  normalizeDomain,
  verifyDomainTxt,
} from './domains';

const domainRecord: DomainVerification = {
  id: '507f1f77bcf86cd799439011',
  domain: 'example.com',
  verificationToken: 'abc123',
  status: 'pending',
};

function createReq(overrides: Partial<ServerRequest> = {}): ServerRequest {
  return {
    query: {},
    params: {},
    body: {},
    headers: {},
    user: {
      _id: { toString: () => '507f1f77bcf86cd799439099' },
      id: '507f1f77bcf86cd799439099',
      role: 'ADMIN',
      tenantId: 'tenant-a',
      name: 'Admin',
    },
    ...overrides,
  } as unknown as ServerRequest;
}

function createRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  return { res, status, json };
}

function createDeps(overrides: Record<string, unknown> = {}) {
  return {
    listDomains: jest.fn().mockResolvedValue([domainRecord]),
    getDomain: jest.fn().mockResolvedValue(domainRecord),
    findDomain: jest.fn().mockResolvedValue(null),
    createDomain: jest.fn().mockResolvedValue(domainRecord),
    setDomainResult: jest.fn().mockResolvedValue({ ...domainRecord, status: 'verified' }),
    deleteDomain: jest.fn().mockResolvedValue(domainRecord),
    resolveTxt: jest.fn().mockResolvedValue([['baanzon-verification=abc123']]),
    audit: jest.fn(),
    ...overrides,
  };
}

describe('domain verification helpers', () => {
  it('normalizes and validates domains', () => {
    expect(normalizeDomain(' Example.COM. ')).toBe('example.com');
    expect(isValidDomain('example.com')).toBe(true);
    expect(isValidDomain('sub.example.co.in')).toBe(true);
    expect(isValidDomain('localhost')).toBe(false);
    expect(isValidDomain('https://example.com')).toBe(false);
    expect(isValidDomain('-bad.example.com')).toBe(false);
    expect(isValidDomain('bad..example.com')).toBe(false);
  });

  it('builds the expected TXT record and verifies chunked records', async () => {
    const expected = expectedDnsRecord('Example.com', 'tok');
    expect(expected).toEqual({
      recordName: '_baanzon-challenge.example.com',
      value: 'baanzon-verification=tok',
    });
    const custom = expectedDnsRecord('example.com', 'tok', {
      txtLabel: '_acme',
      txtPrefix: 'verify=',
    });
    expect(custom).toEqual({ recordName: '_acme.example.com', value: 'verify=tok' });

    const resolver: DnsTxtResolver = jest
      .fn()
      .mockResolvedValue([['baanzon-', 'verification=tok']]);
    const verified = await verifyDomainTxt(resolver, expected.recordName, expected.value);
    expect(verified.verified).toBe(true);

    const missing = await verifyDomainTxt(
      jest.fn().mockResolvedValue([['other=value']]),
      expected.recordName,
      expected.value,
    );
    expect(missing.verified).toBe(false);
    expect(missing.error).toMatch(/not found/i);

    const failed = await verifyDomainTxt(
      jest.fn().mockRejectedValue(new Error('ENOTFOUND')),
      expected.recordName,
      expected.value,
    );
    expect(failed).toEqual({ verified: false, records: [], error: 'ENOTFOUND' });
  });
});

describe('domain handlers', () => {
  it('lists domains with expected DNS values', async () => {
    const deps = createDeps();
    const handlers = createDomainHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.listDomains(createReq(), res);
    expect(deps.listDomains).toHaveBeenCalledWith('tenant-a');
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0].domains[0].dns).toEqual({
      recordName: '_baanzon-challenge.example.com',
      value: 'baanzon-verification=abc123',
    });
  });

  it('adds a normalized domain and rejects invalid or duplicate domains', async () => {
    const deps = createDeps({
      createDomain: jest.fn().mockImplementation(async (_t, input) => ({
        ...domainRecord,
        domain: input.domain,
        verificationToken: input.verificationToken,
      })),
    });
    const handlers = createDomainHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.addDomain(createReq({ body: { domain: 'Example.COM.' } }), res);
    expect(deps.createDomain).toHaveBeenCalledWith(
      'tenant-a',
      expect.objectContaining({ domain: 'example.com', createdBy: '507f1f77bcf86cd799439099' }),
    );
    expect(status).toHaveBeenCalledWith(201);
    expect(json.mock.calls[0][0].domain.dns.recordName).toBe('_baanzon-challenge.example.com');
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.domain_added' }),
    );

    const invalid = createRes();
    await handlers.addDomain(createReq({ body: { domain: 'not a domain' } }), invalid.res);
    expect(invalid.status).toHaveBeenCalledWith(400);

    const duplicateDeps = createDeps({
      findDomain: jest.fn().mockResolvedValue(domainRecord),
    });
    const duplicate = createRes();
    await createDomainHandlers(duplicateDeps).addDomain(
      createReq({ body: { domain: 'example.com' } }),
      duplicate.res,
    );
    expect(duplicate.status).toHaveBeenCalledWith(409);
  });

  it('verifies a domain through the injected DNS resolver', async () => {
    const deps = createDeps({
      resolveTxt: jest.fn().mockResolvedValue([['baanzon-verification=abc123']]),
    });
    const handlers = createDomainHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.verifyDomain(createReq({ params: { id: domainRecord.id } }), res);
    expect(deps.resolveTxt).toHaveBeenCalledWith('_baanzon-challenge.example.com');
    expect(deps.setDomainResult).toHaveBeenCalledWith(
      'tenant-a',
      domainRecord.id,
      expect.objectContaining({ verified: true }),
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0]).toMatchObject({
      verified: true,
      expected: {
        recordName: '_baanzon-challenge.example.com',
        value: 'baanzon-verification=abc123',
      },
    });
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.domain_verified' }),
    );
  });

  it('returns verified false and records the DNS error when TXT is absent', async () => {
    const deps = createDeps({
      resolveTxt: jest.fn().mockRejectedValue(new Error('ENOTFOUND')),
      setDomainResult: jest.fn().mockResolvedValue(domainRecord),
    });
    const handlers = createDomainHandlers(deps);
    const { res, status, json } = createRes();
    await handlers.verifyDomain(createReq({ params: { id: domainRecord.id } }), res);
    expect(deps.setDomainResult).toHaveBeenCalledWith(
      'tenant-a',
      domainRecord.id,
      expect.objectContaining({ verified: false, error: 'ENOTFOUND' }),
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json.mock.calls[0][0]).toMatchObject({ verified: false, error: 'ENOTFOUND' });
    expect(deps.audit).not.toHaveBeenCalled();
  });

  it('removes a domain and returns 404 when missing', async () => {
    const deps = createDeps();
    const handlers = createDomainHandlers(deps);
    const { res, status } = createRes();
    await handlers.removeDomain(createReq({ params: { id: domainRecord.id } }), res);
    expect(deps.deleteDomain).toHaveBeenCalledWith('tenant-a', domainRecord.id);
    expect(status).toHaveBeenCalledWith(200);

    deps.deleteDomain.mockResolvedValueOnce(null);
    const missing = createRes();
    await handlers.removeDomain(createReq({ params: { id: domainRecord.id } }), missing.res);
    expect(missing.status).toHaveBeenCalledWith(404);
  });
});
