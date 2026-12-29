import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  createDataResidencyHandlers,
  createResidencyEvaluator,
  evaluateDataResidency,
  evaluateResidencyRouting,
  normalizeResidencyConstraint,
  resolveEffectiveResidencyPolicy,
  resolveResidencyDeployment,
  selectProviderForResidency,
} from './residency';

describe('data residency evaluation', () => {
  it('normalizes constraints and rejects invalid regions/providers', () => {
    expect(normalizeResidencyConstraint({ region: ' in ' })).toEqual({
      ok: true,
      value: { region: 'IN' },
    });
    expect(
      normalizeResidencyConstraint({
        region: 'in',
        storageRegion: 'ap-south-1',
        allowedProviders: ['OpenAI', 'openai', 'bedrock'],
      }),
    ).toEqual({
      ok: true,
      value: {
        region: 'IN',
        storageRegion: 'AP-SOUTH-1',
        allowedProviders: ['openai', 'bedrock'],
      },
    });
    expect(normalizeResidencyConstraint({ region: '' }).ok).toBe(false);
    expect(normalizeResidencyConstraint({ region: 'IN', allowedProviders: 'openai' }).ok).toBe(
      false,
    );
    expect(
      normalizeResidencyConstraint({ region: 'IN', allowedProviders: ['bad provider'] }).ok,
    ).toBe(false);
  });

  it('requires matching deployment, storage and provider regions', () => {
    const constraint = {
      region: 'IN',
      storageRegion: 'ap-south-1',
      allowedProviders: ['openai', 'bedrock'],
    };
    expect(
      evaluateDataResidency(constraint, {
        region: 'in',
        storageRegion: 'AP-SOUTH-1',
        providerRegions: { openai: 'in', bedrock: 'in' },
      }),
    ).toMatchObject({ satisfied: true, code: 'ok', unavailable: [] });

    const providerOutOfRegion = evaluateDataResidency(constraint, {
      region: 'in',
      storageRegion: 'AP-SOUTH-1',
      providerRegions: { openai: 'in', bedrock: 'ap-south-1' },
    });
    expect(providerOutOfRegion).toMatchObject({
      satisfied: false,
      code: 'residency_unavailable',
      unavailable: ['provider:bedrock@IN'],
    });

    const missing = evaluateDataResidency(constraint, {});
    expect(missing.satisfied).toBe(false);
    expect(missing.code).toBe('residency_unavailable');
    expect(missing.unavailable).toEqual([
      'deployment:IN',
      'storage:AP-SOUTH-1',
      'provider:openai@IN',
      'provider:bedrock@IN',
    ]);

    const wrongRegion = evaluateDataResidency(
      { region: 'IN' },
      { region: 'US', storageRegion: 'ap-south-1' },
    );
    expect(wrongRegion.satisfied).toBe(false);
    expect(wrongRegion.unavailable).toEqual(['deployment:IN']);
  });

  it('selects only an allowed provider configured in the required region', () => {
    const deployment = {
      region: 'IN',
      providerRegions: { openai: 'IN', bedrock: 'US', local: 'IN' },
    };
    expect(
      selectProviderForResidency({ region: 'IN', allowedProviders: ['openai'] }, deployment),
    ).toEqual({ ok: true, provider: 'openai' });
    expect(
      selectProviderForResidency({ region: 'IN', allowedProviders: ['bedrock'] }, deployment),
    ).toEqual({
      ok: false,
      code: 'residency_unavailable',
      reason: 'no_provider_in_region',
    });
    expect(
      selectProviderForResidency(
        { region: 'IN', allowedProviders: ['openai'] },
        deployment,
        'bedrock',
      ),
    ).toEqual({
      ok: false,
      code: 'residency_unavailable',
      reason: 'provider_not_allowed:bedrock',
    });
    expect(selectProviderForResidency({ region: 'IN' }, deployment)).toEqual({
      ok: true,
      provider: 'openai',
    });
  });

  it('resolves deployment metadata from env/config and stays null when unknown', () => {
    expect(resolveResidencyDeployment({}, {})).toEqual({
      region: null,
      storageRegion: null,
    });
    expect(
      resolveResidencyDeployment(
        { cloudfront: { storageRegion: 'ap-south-1' } },
        {
          DEPLOYMENT_REGION: 'in',
          PROVIDER_REGIONS: '{"openai":"in","bad":"??"}',
        },
      ),
    ).toEqual({
      region: 'IN',
      storageRegion: 'AP-SOUTH-1',
      providerRegions: { openai: 'IN' },
    });
  });

  it('prefers a user policy over a workspace policy', () => {
    const policies = [
      {
        id: 'ws',
        scope: 'workspace' as const,
        targetId: 'tenant-a',
        enabled: true,
        residency: { region: 'IN' },
      },
      {
        id: 'user',
        scope: 'user' as const,
        targetId: 'u1',
        enabled: true,
        residency: { region: 'IN' },
      },
    ];
    expect(
      resolveEffectiveResidencyPolicy(policies, { userId: 'u1', tenantId: 'tenant-a' })?.id,
    ).toBe('user');
    expect(
      resolveEffectiveResidencyPolicy(policies, { userId: 'u2', tenantId: 'tenant-a' })?.id,
    ).toBe('ws');
    expect(
      resolveEffectiveResidencyPolicy(policies, { userId: 'u2', tenantId: 'tenant-b' }),
    ).toBeUndefined();
  });
});

describe('residency routing gate', () => {
  const policy = {
    id: 'p1',
    scope: 'workspace' as const,
    targetId: 'tenant-a',
    enabled: true,
    residency: { region: 'IN', allowedProviders: ['opraiz', 'github'] },
  };
  const deployment = {
    region: 'IN',
    providerRegions: { opraiz: 'IN', github: 'IN' },
  };

  it('allows calls when no policy applies', () => {
    expect(evaluateResidencyRouting({ policy: null, deployment: {}, provider: 'opraiz' })).toEqual({
      ok: true,
    });
  });

  it('fails closed when deployment or provider does not satisfy the policy', () => {
    expect(
      evaluateResidencyRouting({ policy, deployment: { region: 'US' }, provider: 'opraiz' }),
    ).toMatchObject({ ok: false, code: 'residency_unavailable' });
    expect(evaluateResidencyRouting({ policy, deployment, provider: 'slack' })).toMatchObject({
      ok: false,
      code: 'residency_unavailable',
    });
    expect(evaluateResidencyRouting({ policy, deployment, provider: 'opraiz' })).toEqual({
      ok: true,
    });
  });

  it('builds an evaluator that fails closed on policy lookup failure', async () => {
    const evaluator = createResidencyEvaluator({
      listPolicies: jest.fn().mockRejectedValue(new Error('db down')),
      getDeployment: () => deployment,
    });
    await expect(
      evaluator({ userId: 'u1', tenantId: 'tenant-a', provider: 'opraiz' }),
    ).resolves.toEqual({
      ok: false,
      code: 'residency_unavailable',
      reason: 'policy_lookup_failed',
    });

    const allowedEvaluator = createResidencyEvaluator({
      listPolicies: jest.fn().mockResolvedValue([policy]),
      getDeployment: () => deployment,
    });
    await expect(
      allowedEvaluator({ userId: 'u1', tenantId: 'tenant-a', provider: 'opraiz' }),
    ).resolves.toEqual({ ok: true });
    await expect(
      allowedEvaluator({ userId: 'u1', tenantId: 'tenant-a', provider: 'slack' }),
    ).resolves.toMatchObject({ ok: false, code: 'residency_unavailable' });
  });
});

describe('createDataResidencyHandlers', () => {
  const policy = {
    id: '507f1f77bcf86cd799439011',
    scope: 'user' as const,
    targetId: 'u1',
    enabled: true,
    residency: { region: 'IN' },
  };

  function req(overrides: Record<string, unknown> = {}): ServerRequest {
    return {
      params: {},
      body: {},
      headers: {},
      user: { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a', name: 'Admin' },
      ...overrides,
    } as unknown as ServerRequest;
  }

  function res() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    return { res: { status, json } as unknown as Response, status, json };
  }

  function deps(overrides: Record<string, unknown> = {}) {
    return {
      listPolicies: jest.fn().mockResolvedValue([policy]),
      upsertPolicy: jest.fn().mockResolvedValue(policy),
      deletePolicy: jest.fn().mockResolvedValue(policy),
      getDeployment: jest.fn().mockReturnValue({ region: 'IN' }),
      audit: jest.fn(),
      ...overrides,
    };
  }

  it('lists policies with honest enforcement status', async () => {
    const d = deps({ getDeployment: jest.fn().mockReturnValue({ region: 'US' }) });
    const handlers = createDataResidencyHandlers(d);
    const { res: r, status, json } = res();
    await handlers.listPolicies(req(), r);
    expect(status).toHaveBeenCalledWith(200);
    const body = json.mock.calls[0][0];
    expect(body.deployment).toEqual({ region: 'US' });
    expect(body.policies[0].enforcement).toMatchObject({
      satisfied: false,
      code: 'residency_unavailable',
      unavailable: ['deployment:IN'],
    });
  });

  it('stores a policy only when the deployment can satisfy it', async () => {
    const d = deps();
    const handlers = createDataResidencyHandlers(d);
    const ok = res();
    await handlers.upsertPolicy(
      req({ body: { scope: 'user', targetId: 'u1', residency: { region: 'IN' } } }),
      ok.res,
    );
    expect(d.upsertPolicy).toHaveBeenCalledWith('tenant-a', {
      scope: 'user',
      targetId: 'u1',
      enabled: true,
      residency: { region: 'IN' },
      updatedBy: 'admin-1',
    });
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.data_residency_updated' }),
    );

    const unavailable = deps({ getDeployment: jest.fn().mockReturnValue({}) });
    const handlers2 = createDataResidencyHandlers(unavailable);
    const rejected = res();
    await handlers2.upsertPolicy(
      req({ body: { scope: 'user', targetId: 'u1', residency: { region: 'IN' } } }),
      rejected.res,
    );
    expect(unavailable.upsertPolicy).not.toHaveBeenCalled();
    expect(rejected.status).toHaveBeenCalledWith(409);
    expect(rejected.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'residency_unavailable',
        code: 'residency_unavailable',
      }),
    );
    expect(unavailable.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enterprise.data_residency_rejected',
        outcome: 'failure',
      }),
    );
  });

  it('validates input and deletes policies', async () => {
    const d = deps();
    const handlers = createDataResidencyHandlers(d);
    for (const body of [
      { scope: 'org', targetId: 'u1', residency: { region: 'IN' } },
      { scope: 'user', targetId: '', residency: { region: 'IN' } },
      { scope: 'user', targetId: 'u1', residency: {} },
      { scope: 'user', targetId: 'u1', residency: { region: 'IN' }, enabled: 'yes' },
    ]) {
      const { res: r, status } = res();
      await handlers.upsertPolicy(req({ body }), r);
      expect(status).toHaveBeenCalledWith(400);
    }
    expect(d.upsertPolicy).not.toHaveBeenCalled();

    const deleted = res();
    await handlers.deletePolicy(req({ params: { id: 'p1' } }), deleted.res);
    expect(d.deletePolicy).toHaveBeenCalledWith('tenant-a', 'p1');
    expect(deleted.status).toHaveBeenCalledWith(200);
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'enterprise.data_residency_deleted' }),
    );
  });
});
