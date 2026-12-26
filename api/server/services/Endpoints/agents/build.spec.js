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
});
