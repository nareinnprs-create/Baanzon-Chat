import type { TEntitlementOverride } from 'librechat-data-provider';
import type { EntitlementEnforcerDeps } from './enforce';
import {
  createEntitlementEnforcer,
  normalizeEntitlementPlan,
  resolveBillingLimitsConfig,
} from './enforce';

const now = () => new Date(2026, 11, 3, 12, 0, 0);

function enforcer(overrides: Partial<EntitlementEnforcerDeps> = {}) {
  const deps: EntitlementEnforcerDeps = {
    listPlanEntitlements: jest.fn().mockResolvedValue([]),
    sumUsage: jest.fn().mockResolvedValue(0),
    createUsageRecord: jest.fn().mockResolvedValue({}),
    now,
    ...overrides,
  };
  return { instance: createEntitlementEnforcer(deps), deps };
}

describe('normalizeEntitlementPlan', () => {
  it('maps the product lite tier onto the basic entitlement plan', () => {
    expect(normalizeEntitlementPlan('lite')).toBe('basic');
    expect(normalizeEntitlementPlan('PRO')).toBe('pro');
    expect(normalizeEntitlementPlan('unknown')).toBe('free');
  });
});

describe('resolveBillingLimitsConfig', () => {
  it('returns limits for valid billing config and ignores malformed blocks', () => {
    expect(resolveBillingLimitsConfig({ limits: { free: { media: 5 } } })).toEqual({
      free: { media: 5 },
    });
    expect(resolveBillingLimitsConfig({ limits: { free: { media: 'lots' } } })).toEqual({});
    expect(resolveBillingLimitsConfig(undefined)).toEqual({});
  });
});

describe('createEntitlementEnforcer.check', () => {
  it('allows when nothing is configured and no fallback cap exists', async () => {
    const { instance } = enforcer();
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'media',
      window: 'day',
    });
    expect(result).toMatchObject({ allowed: true, limit: -1, configured: false });
  });

  it('uses the fallback cap when no entitlement limit is configured', async () => {
    const { instance, deps } = enforcer();
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'media',
      window: 'day',
      fallbackLimit: 5,
      fallbackUsed: 4,
    });
    expect(result).toMatchObject({
      allowed: true,
      limit: 5,
      used: 4,
      remaining: 1,
      configured: false,
    });
    expect(deps.sumUsage).not.toHaveBeenCalled();
  });

  it('blocks at the fallback cap through assertWithinLimit', async () => {
    const { instance } = enforcer();
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'agentCompute',
      window: 'day',
      fallbackLimit: 30,
      fallbackUsed: 30,
    });
    expect(result).toMatchObject({ allowed: false, limit: 30, used: 30, remaining: 0 });
  });

  it('meters configured config levers from usage records instead of the fallback counter', async () => {
    const { instance, deps } = enforcer({
      sumUsage: jest.fn().mockResolvedValue(9),
    });
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'media',
      window: 'day',
      config: { free: { media: 10 } },
      fallbackLimit: 5,
      fallbackUsed: 5,
    });
    expect(result).toMatchObject({ allowed: true, limit: 10, used: 9, configured: true });
    expect(deps.sumUsage).toHaveBeenCalledWith({
      userId: 'u1',
      key: 'media',
      from: new Date(2026, 11, 3, 0, 0, 0, 0),
    });
  });

  it('blocks when configured usage records reach the resolved limit', async () => {
    const { instance } = enforcer({
      listPlanEntitlements: jest
        .fn()
        .mockResolvedValue([
          { plan: 'free', resource: 'voice', scope: 'global', limit: 600 },
        ] as TEntitlementOverride[]),
      sumUsage: jest.fn().mockResolvedValue(600),
    });
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'voice',
      window: 'day',
      fallbackLimit: 600,
    });
    expect(result).toMatchObject({ allowed: false, limit: 600, used: 600, configured: true });
  });

  it('treats an explicit unlimited (-1) override as uncapped rather than falling back', async () => {
    const { instance } = enforcer({
      listPlanEntitlements: jest
        .fn()
        .mockResolvedValue([
          { plan: 'free', resource: 'media', scope: 'global', limit: -1 },
        ] as TEntitlementOverride[]),
    });
    const result = await instance.check({
      userId: 'u1',
      plan: 'free',
      resource: 'media',
      window: 'day',
      fallbackLimit: 5,
      fallbackUsed: 99,
    });
    expect(result).toMatchObject({ allowed: true, limit: -1, configured: true });
  });

  it('falls back to the existing tier cap when the entitlement store throws', async () => {
    const storeFailure = enforcer({
      listPlanEntitlements: jest.fn().mockRejectedValue(new Error('db down')),
    });
    await expect(
      storeFailure.instance.check({
        userId: 'u1',
        plan: 'free',
        resource: 'media',
        fallbackLimit: 5,
        fallbackUsed: 5,
      }),
    ).resolves.toMatchObject({ allowed: false, limit: 5, used: 5, configured: false });
  });

  it('fails open when the usage meter sum throws', async () => {
    const sumFailure = enforcer({
      sumUsage: jest.fn().mockRejectedValue(new Error('sum failed')),
    });
    await expect(
      sumFailure.instance.check({
        userId: 'u1',
        plan: 'free',
        resource: 'media',
        config: { free: { media: 5 } },
      }),
    ).resolves.toMatchObject({ allowed: true, limit: 5, configured: true });
  });
});

describe('createEntitlementEnforcer.record', () => {
  it('records user-scoped usage and ignores non-positive values', async () => {
    const { instance, deps } = enforcer();
    await instance.record({ userId: 'u1', resource: 'media', value: 1, unit: 'image' });
    await instance.record({ userId: 'u1', resource: 'media', value: 0, unit: 'image' });
    expect(deps.createUsageRecord).toHaveBeenCalledTimes(1);
    expect(deps.createUsageRecord).toHaveBeenCalledWith({
      scope: 'user',
      userId: 'u1',
      key: 'media',
      value: 1,
      unit: 'image',
      metadata: undefined,
    });
  });

  it('swallows write failures so metering never breaks a request', async () => {
    const { instance } = enforcer({
      createUsageRecord: jest.fn().mockRejectedValue(new Error('write failed')),
    });
    await expect(
      instance.record({ userId: 'u1', resource: 'voice', value: 10 }),
    ).resolves.toBeUndefined();
  });
});

describe('createEntitlementEnforcer.resolveEffectiveLimit', () => {
  it('returns the configured limit or falls back to the existing tier cap', async () => {
    const { instance } = enforcer({
      listPlanEntitlements: jest
        .fn()
        .mockResolvedValue([
          { plan: 'basic', resource: 'media', scope: 'global', limit: 25 },
        ] as TEntitlementOverride[]),
    });
    await expect(
      instance.resolveEffectiveLimit({ plan: 'lite', resource: 'media', fallbackLimit: 15 }),
    ).resolves.toBe(25);
    await expect(
      instance.resolveEffectiveLimit({ plan: 'pro', resource: 'media', fallbackLimit: 75 }),
    ).resolves.toBe(75);
  });
});
