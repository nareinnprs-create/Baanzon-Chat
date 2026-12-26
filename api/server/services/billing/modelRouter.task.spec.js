const {
  inferTaskLane,
  routeModel,
  routeModelForTask,
  routeRequestModel,
} = require('./modelRouter');

describe('task-aware model routing', () => {
  it.each([
    ['Write a python function to reverse a list', 'coding'],
    ['```ts\nconst x = await load();\n```', 'coding'],
    ['SELECT id FROM users where active = true', 'coding'],
    ['Debug this stack trace from my npm build', 'coding'],
    ['Prove step by step that the square root of 2 is irrational', 'reasoning'],
    ['Analyze the trade-offs of this architecture decision', 'reasoning'],
    ['Solve the probability puzzle step by step', 'reasoning'],
    ['Hello', 'fast'],
    ['thanks!', 'fast'],
    ['What is the capital of France?', null],
    ['Summarize this paragraph in two lines', null],
    ['', null],
  ])('infers lane for %j', (text, lane) => {
    expect(inferTaskLane(text)).toBe(lane);
  });

  it('routes auto requests to the inferred lane primary for the tier', () => {
    expect(routeModelForTask('free', 'auto', 'Write a python function')).toMatchObject({
      lane: 'coding',
      model: routeModel('free', 'baanzon-code').model,
    });
    expect(routeModelForTask('pro', '', 'Prove this step by step')).toMatchObject({
      lane: 'reasoning',
      model: routeModel('pro', 'baanzon-reasoning').model,
    });
    expect(routeModelForTask('lite', 'auto', 'hello')).toMatchObject({
      lane: 'fast',
      model: routeModel('lite', 'baanzon-swift').model,
    });
    expect(routeModelForTask('free', undefined, 'Summarize this')).toMatchObject({
      lane: 'balanced',
      model: routeModel('free', 'baanzon-intelligence').model,
    });
  });

  it('keeps the tier budgets and failover chain of the chosen lane', () => {
    const routed = routeModelForTask('free', 'auto', 'refactor this function');
    expect(routed.maxContextTokens).toBe(24000);
    expect(routed.chain[0]).toBe('@cf/qwen/qwen2.5-coder-32b-instruct');
  });

  it('never overrides an explicit slug, alias or concrete model id', () => {
    expect(routeModelForTask('free', 'baanzon-vision', 'Write a python function')).toMatchObject({
      model: routeModel('free', 'baanzon-vision').model,
    });
    expect(routeModelForTask('free', 'baanzon-code', 'Prove this step by step')).toMatchObject({
      model: routeModel('free', 'baanzon-code').model,
    });
    expect(routeModelForTask('free', 'baanzon-turbo', 'Write a python function')).toMatchObject({
      model: routeModel('free', 'baanzon-swift').model,
    });
    expect(
      routeModelForTask('free', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Write code'),
    ).toEqual({ model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' });
  });

  it('keeps Indic reordering inside the inferred lane chain', () => {
    const routed = routeModelForTask('pro', 'auto', 'इस function को debug करो');
    expect(routed.lane).toBe('coding');
    expect(routed.chain[0]).toBe('@cf/zai-org/glm-5.3');
    expect(routed.chain).toContain('@cf/qwen/qwen2.5-coder-32b-instruct');
  });

  it.each([
    ['free', 'Write a python function to reverse a list', 'coding', 'baanzon-code'],
    ['lite', '```ts\nconst x = await load();\n```', 'coding', 'baanzon-code'],
    ['pro', 'Debug this stack trace from my npm build', 'coding', 'baanzon-code'],
    [
      'free',
      'Prove step by step that the square root of 2 is irrational',
      'reasoning',
      'baanzon-reasoning',
    ],
    [
      'lite',
      'Analyze the trade-offs of this architecture decision',
      'reasoning',
      'baanzon-reasoning',
    ],
    ['pro', 'Solve the probability puzzle step by step', 'reasoning', 'baanzon-reasoning'],
    ['free', 'Hello', 'fast', 'baanzon-swift'],
    ['lite', 'thanks!', 'fast', 'baanzon-swift'],
    ['pro', 'good morning', 'fast', 'baanzon-swift'],
    ['free', 'Summarize this paragraph in two lines', 'balanced', 'baanzon-intelligence'],
    ['pro', 'What is the capital of France?', 'balanced', 'baanzon-intelligence'],
  ])('routing eval: tier=%s auto text routes to %s lane for %s', (tier, text, lane, slug) => {
    const routed = routeModelForTask(tier, 'auto', text);
    expect(routed).toMatchObject({
      lane,
      model: routeModel(tier, slug).model,
      chain: routeModel(tier, slug).chain,
    });
    expect(routed.maxContextTokens).toBe(routeModel(tier, slug).maxContextTokens);
  });

  it('treats auto case-insensitively and trims explicit model keys', () => {
    expect(routeModelForTask('free', '  AUTO  ', 'Write a function').lane).toBe('coding');
    expect(routeModelForTask('free', '  baanzon-vision  ', 'Write a function').model).toBe(
      routeModel('free', 'baanzon-vision').model,
    );
  });

  it('routeRequestModel honors an explicit lane before task inference', () => {
    expect(routeRequestModel('pro', 'auto', 'vision', 'Write a python function')).toMatchObject({
      model: routeModel('pro', 'baanzon-vision').model,
    });
    expect(routeRequestModel('pro', '', 'coding', 'Prove step by step')).toMatchObject({
      model: routeModel('pro', 'baanzon-code').model,
    });
    expect(
      routeRequestModel('pro', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'vision', 'hi'),
    ).toEqual({ model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' });
  });

  it('routeRequestModel keeps balanced explicit models and pins auto to balanced', () => {
    expect(routeRequestModel('free', 'baanzon-code', 'balanced', 'hello')).toMatchObject({
      model: routeModel('free', 'baanzon-code').model,
    });
    expect(routeRequestModel('free', 'auto', 'balanced', 'Write a python function')).toMatchObject({
      lane: 'balanced',
      model: routeModel('free', 'baanzon-intelligence').model,
    });
    expect(routeRequestModel('free', 'auto', undefined, 'hello')).toMatchObject({
      lane: 'fast',
      model: routeModel('free', 'baanzon-swift').model,
    });
  });

  it('routeRequestModel never overrides an explicit model on the agents call site', () => {
    for (const requested of [
      'baanzon-vision',
      'baanzon-code',
      'baanzon-reasoning',
      'baanzon-swift',
      'baanzon-turbo',
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    ]) {
      const routed = routeRequestModel('pro', requested, '', 'Write a python function');
      expect(routed.model).toBe(routeModel('pro', requested).model);
    }
  });
});
