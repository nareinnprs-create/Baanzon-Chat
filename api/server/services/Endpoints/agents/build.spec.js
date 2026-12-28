const mockLoadAgent = jest.fn();
const mockGetMCPServerTools = jest.fn();
const mockGetAccessibleMCPServers = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  loadAgent: (...args) => mockLoadAgent(...args),
  assertChatModelLane: jest.fn(),
  resolveVisionModel: (model) => model,
}));

jest.mock('~/server/services/Config', () => ({
  getMCPServerTools: (...args) => mockGetMCPServerTools(...args),
}));

jest.mock('~/server/services/MCP', () => ({
  getAccessibleMCPServers: (...args) => mockGetAccessibleMCPServers(...args),
}));

jest.mock('~/models', () => ({
  getAgent: jest.fn(),
  getSkillByName: jest.fn(),
  listSkillsByAccess: jest.fn(),
  listAlwaysApplySkills: jest.fn(),
}));

const { routeModel } = require('~/server/services/billing/modelRouter');
const { buildOptions } = require('./build');

const makeReq = ({ tier = 'free', model, text, lane } = {}) => ({
  user: { id: 'u1', role: 'USER', subscriptionTier: tier },
  body: { model, text, lane },
  config: {},
});

const build = (req, parsedBody = {}) => buildOptions(req, 'agents', parsedBody, undefined);

describe('agents buildOptions model routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoadAgent.mockResolvedValue({ id: 'agent-1' });
  });

  it('routes auto requests through task inference on the agents path', () => {
    const options = build(makeReq({ model: 'auto', text: 'Write a python function' }));
    expect(options.model_parameters.model).toBe(routeModel('free', 'baanzon-code').model);
    expect(options.model_parameters.maxContextTokens).toBe(24000);
  });

  it('routes reasoning and fast auto requests to their lane primaries', () => {
    expect(
      build(makeReq({ tier: 'pro', model: 'auto', text: 'Prove this step by step' }))
        .model_parameters.model,
    ).toBe(routeModel('pro', 'baanzon-reasoning').model);

    expect(build(makeReq({ tier: 'lite', model: '', text: 'hello' })).model_parameters.model).toBe(
      routeModel('lite', 'baanzon-swift').model,
    );
  });

  it('preserves explicit models regardless of message text', () => {
    const options = build(
      makeReq({ tier: 'free', model: 'baanzon-vision', text: 'Write a python function' }),
    );
    expect(options.model_parameters.model).toBe(routeModel('free', 'baanzon-vision').model);
  });

  it('honors an explicit lane over task inference', () => {
    const options = build(
      makeReq({ tier: 'pro', model: 'auto', lane: 'coding', text: 'Prove this step by step' }),
    );
    expect(options.model_parameters.model).toBe(routeModel('pro', 'baanzon-code').model);
  });

  it('applies the same routing to non-agent custom endpoint chats', () => {
    const req = makeReq({ tier: 'pro', model: 'auto', text: 'Write a python function' });
    const options = buildOptions(req, 'Opraiz', {}, 'custom');
    expect(options.model_parameters.model).toBe(routeModel('pro', 'baanzon-code').model);
    expect(options.model_parameters.maxContextTokens).toBe(240000);
    expect(options.model_parameters.max_tokens).toBe(16000);
  });

  it('applies Indic chain reordering on custom endpoints and keeps tier budgets', () => {
    const req = makeReq({
      tier: 'free',
      model: 'baanzon-intelligence',
      text: 'मुझे एक कविता सुनाओ',
    });
    const options = buildOptions(req, 'Opraiz', {}, 'custom');
    expect(options.model_parameters.model).toBe('@cf/zai-org/glm-5.3');
    expect(options.model_parameters.max_tokens).toBe(8000);
  });

  it('maps thinking effort aliases to reasoning_effort and clears auto/none', () => {
    const high = buildOptions(
      makeReq({ tier: 'pro', model: 'baanzon-reasoning', text: 'hi' }),
      'Opraiz',
      { effort: 'HIGH' },
      'custom',
    );
    expect(high.model_parameters.reasoning_effort).toBe('high');
    expect(high.model_parameters.effort).toBeUndefined();

    const auto = buildOptions(
      {
        ...makeReq({ tier: 'pro', model: 'baanzon-reasoning', text: 'hi' }),
        body: { model: 'baanzon-reasoning', text: 'hi', reasoning_effort: 'auto' },
      },
      'Opraiz',
      { reasoning_effort: 'auto' },
      'custom',
    );
    expect(auto.model_parameters.reasoning_effort).toBeUndefined();
  });

  it('still applies tier budgets when a custom model is not a Baanzon key', () => {
    const options = buildOptions(
      makeReq({ tier: 'lite', model: 'my-custom-model', text: 'hi' }),
      'CustomProvider',
      {},
      'custom',
    );
    expect(options.model_parameters.model).toBe('my-custom-model');
    expect(options.model_parameters.maxContextTokens).toBe(900000);
    expect(options.model_parameters.max_tokens).toBe(12000);
  });
});
