import { createEnterprisePolicyMethods } from './enterprisePolicy';

const mockFind = jest.fn();
const mockFindOneAndUpdate = jest.fn();
const mockFindOneAndDelete = jest.fn();
const mockModel = {
  find: (...args: unknown[]) => mockFind(...args),
  findOneAndUpdate: (...args: unknown[]) => mockFindOneAndUpdate(...args),
  findOneAndDelete: (...args: unknown[]) => mockFindOneAndDelete(...args),
};

jest.mock('~/models/enterprise', () => ({
  ensureEnterpriseModels: () => ({ EnterprisePolicy: mockModel }),
}));

const ID = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-01-01T00:00:00.000Z');

function doc(overrides: Record<string, unknown> = {}) {
  return {
    _id: { toString: () => ID },
    tenantId: 'tenant-a',
    kind: 'ip_allowlist',
    scope: 'workspace',
    targetId: 'ws-1',
    enabled: true,
    cidrs: ['10.0.0.0/8'],
    updatedBy: 'admin-1',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('createEnterprisePolicyMethods', () => {
  const methods = createEnterprisePolicyMethods({} as never);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists policies for a tenant and for the legacy unscoped tenant', async () => {
    mockFind.mockReturnValueOnce({
      sort: () => ({ lean: async () => [doc()] }),
    });
    await expect(methods.listEnterprisePolicies('ip_allowlist', 'tenant-a')).resolves.toEqual([
      expect.objectContaining({ id: ID, tenantId: 'tenant-a', cidrs: ['10.0.0.0/8'] }),
    ]);
    expect(mockFind).toHaveBeenCalledWith({ kind: 'ip_allowlist', tenantId: 'tenant-a' });

    mockFind.mockReturnValueOnce({
      sort: () => ({
        lean: async () => [
          doc({
            _id: undefined,
            tenantId: undefined,
            enabled: false,
            cidrs: undefined,
            updatedBy: undefined,
            createdAt: undefined,
            updatedAt: undefined,
          }),
        ],
      }),
    });
    await expect(methods.listEnterprisePolicies('ip_allowlist')).resolves.toEqual([
      { id: '', kind: 'ip_allowlist', scope: 'workspace', targetId: 'ws-1', enabled: false },
    ]);
    expect(mockFind).toHaveBeenCalledWith({
      kind: 'ip_allowlist',
      $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: '' }],
    });
  });

  it('maps residency policies including storage region and allowed providers', async () => {
    mockFindOneAndUpdate.mockResolvedValueOnce(
      doc({
        kind: 'data_residency',
        cidrs: undefined,
        residency: { region: 'in', storageRegion: 'ap-south-1', allowedProviders: ['opraiz'] },
      }),
    );
    await expect(
      methods.upsertEnterprisePolicy('tenant-a', {
        kind: 'data_residency',
        scope: 'user',
        targetId: 'u-1',
        residency: { region: 'in', storageRegion: 'ap-south-1', allowedProviders: ['opraiz'] },
      }),
    ).resolves.toMatchObject({
      residency: { region: 'in', storageRegion: 'ap-south-1', allowedProviders: ['opraiz'] },
    });
    expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
      {
        kind: 'data_residency',
        scope: 'user',
        targetId: 'u-1',
        tenantId: 'tenant-a',
      },
      expect.objectContaining({
        $set: expect.objectContaining({
          enabled: true,
          residency: { region: 'in', storageRegion: 'ap-south-1', allowedProviders: ['opraiz'] },
        }),
        $unset: { cidrs: 1 },
        $setOnInsert: { tenantId: 'tenant-a' },
      }),
      expect.objectContaining({ upsert: true, new: true }),
    );
  });

  it('upserts ip allowlists and omits optional fields when absent', async () => {
    mockFindOneAndUpdate.mockResolvedValueOnce(
      doc({
        residency: { region: 'in', storageRegion: null },
        updatedBy: undefined,
      }),
    );
    await expect(
      methods.upsertEnterprisePolicy(undefined, {
        kind: 'ip_allowlist',
        scope: 'workspace',
        targetId: 'ws-2',
        enabled: false,
        cidrs: ['192.168.0.0/16'],
      }),
    ).resolves.toMatchObject({ residency: { region: 'in' }, enabled: true });
    expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
      {
        kind: 'ip_allowlist',
        scope: 'workspace',
        targetId: 'ws-2',
        $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: '' }],
      },
      {
        $set: { enabled: false, cidrs: ['192.168.0.0/16'] },
        $unset: { residency: 1 },
      },
      expect.any(Object),
    );

    mockFindOneAndUpdate.mockResolvedValueOnce(doc({ cidrs: undefined }));
    await methods.upsertEnterprisePolicy('tenant-a', {
      kind: 'ip_allowlist',
      scope: 'workspace',
      targetId: 'ws-3',
      updatedBy: 'admin-2',
    });
    expect(mockFindOneAndUpdate).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({
        $set: { enabled: true, updatedBy: 'admin-2', cidrs: [] },
      }),
      expect.any(Object),
    );
  });

  it('deletes a policy by valid ObjectId and rejects malformed ids', async () => {
    await expect(
      methods.deleteEnterprisePolicy('tenant-a', 'ip_allowlist', 'bad'),
    ).resolves.toBeNull();
    expect(mockFindOneAndDelete).not.toHaveBeenCalled();

    mockFindOneAndDelete.mockReturnValueOnce({ lean: async () => doc() });
    await expect(
      methods.deleteEnterprisePolicy('tenant-a', 'ip_allowlist', ID),
    ).resolves.toMatchObject({ id: ID });
    expect(mockFindOneAndDelete).toHaveBeenCalledWith({
      _id: ID,
      kind: 'ip_allowlist',
      tenantId: 'tenant-a',
    });

    mockFindOneAndDelete.mockReturnValueOnce({ lean: async () => null });
    await expect(methods.deleteEnterprisePolicy(undefined, 'ip_allowlist', ID)).resolves.toBeNull();
  });
});
