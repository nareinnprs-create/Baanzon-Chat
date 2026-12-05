import { createDeepResearchRunner } from './executor';
import { RESEARCH_TEMPLATES } from './templates';

const llm = { call: jest.fn() };

function runner() {
  return createDeepResearchRunner({
    searchProvider: { search: async () => [] },
    llm,
  } as never);
}

describe('deep research plan uses the selected template', () => {
  it('builds one step per section of the chosen template', async () => {
    const r = runner();
    const plan = await r.createPlan(
      { topic: 'Indian EV charging', templateId: 'policy' },
      new AbortController().signal,
    );

    expect(plan.steps).toHaveLength(RESEARCH_TEMPLATES.policy.sections.length);
    expect(plan.steps.map((step) => step.title)).toEqual(RESEARCH_TEMPLATES.policy.sections);
    expect(plan.steps[0].query).toContain('Indian EV charging');
  });

  it('falls back to the market template for an unknown id', async () => {
    const r = runner();
    const plan = await r.createPlan(
      { topic: 'x', templateId: 'nonsense' },
      new AbortController().signal,
    );
    expect(plan.steps.map((step) => step.title)).toEqual(RESEARCH_TEMPLATES.market.sections);
  });

  it('keeps working when no template is supplied', async () => {
    const r = runner();
    const plan = await r.createPlan({ topic: 'x' }, new AbortController().signal);
    expect(plan.steps.length).toBeGreaterThan(0);
  });
});
