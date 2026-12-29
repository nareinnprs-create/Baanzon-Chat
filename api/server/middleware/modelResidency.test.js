const { createModelResidencyMiddleware } = require('./modelResidency');

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('model residency middleware', () => {
  it('allows requests when no residency policy applies', async () => {
    const evaluator = jest.fn(async () => ({ ok: true }));
    const mw = createModelResidencyMiddleware({ evaluator });
    const res = mockRes();
    const next = jest.fn();
    await mw({ user: { id: 'u1', tenantId: 't1' } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(evaluator).toHaveBeenCalledWith({ userId: 'u1', tenantId: 't1' });
  });

  it('fails closed with residency_unavailable when the policy cannot be satisfied', async () => {
    const evaluator = jest.fn(async () => ({
      ok: false,
      code: 'residency_unavailable',
      reason: 'provider_not_allowed:opraiz',
    }));
    const mw = createModelResidencyMiddleware({ evaluator });
    const res = mockRes();
    const next = jest.fn();
    await mw({ user: { id: 'u1', tenantId: 't1' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(451);
    expect(res.body).toMatchObject({
      error: 'residency_unavailable',
      code: 'residency_unavailable',
    });
  });

  it('fails closed when the policy lookup throws', async () => {
    const evaluator = jest.fn(async () => {
      throw new Error('mongo down');
    });
    const mw = createModelResidencyMiddleware({ evaluator });
    const res = mockRes();
    const next = jest.fn();
    await mw({ user: { id: 'u1' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'residency_unavailable' });
  });
});
