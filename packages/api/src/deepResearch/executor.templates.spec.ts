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

  it('carries the scope into every step query', async () => {
    const r = runner();
    const plan = await r.createPlan(
      {
        topic: 'EV charging',
        templateId: 'market',
        scope: { region: 'IN', dateRange: 'year', depth: 'deep', language: 'hi' },
      },
      new AbortController().signal,
    );

    for (const step of plan.steps) {
      expect(step.query).toContain('region: IN');
      expect(step.query).toContain('published in the last year');
      expect(step.query).toContain('depth: deep');
      expect(step.query).toContain('answer in language: hi');
    }
  });

  it('leaves the query untouched for a default scope', async () => {
    const r = runner();
    const withDefault = await r.createPlan(
      {
        topic: 'EV charging',
        templateId: 'market',
        scope: { region: 'global', dateRange: 'any', depth: 'standard', language: 'en' },
      },
      new AbortController().signal,
    );
    const withoutScope = await r.createPlan(
      { topic: 'EV charging', templateId: 'market' },
      new AbortController().signal,
    );

    expect(withDefault.steps.map((step) => step.query)).toEqual(
      withoutScope.steps.map((step) => step.query),
    );
  });
});

describe('deep research follow-up questions', () => {
  it('answers from the report and passes the question to the model', async () => {
    const complete = jest.fn(async (_prompt: string) => 'Because the report says so.');
    const r = createDeepResearchRunner({ llm: { complete } } as never);

    const answer = await r.askReport(
      {
        report: {
          planId: 'p1',
          title: 'EV charging',
          summary: 'Demand is growing.',
          generatedAt: '2026-12-06T10:00:00.000Z',
          citations: [],
          sections: [{ id: 's1', heading: 'Demand', body: 'Demand rose 40%.', citations: [] }],
        },
        question: 'How fast did demand grow?',
      },
      new AbortController().signal,
    );

    expect(answer).toBe('Because the report says so.');
    const prompt = complete.mock.calls[0][0] as unknown as string;
    expect(prompt).toContain('How fast did demand grow?');
    expect(prompt).toContain('Demand rose 40%.');
  });

  it('refuses when no model is wired', async () => {
    const r = createDeepResearchRunner({ searchProvider: { search: async () => [] } } as never);
    await expect(
      r.askReport(
        { report: { title: 't', summary: '', sections: [] } as never, question: 'q' },
        new AbortController().signal,
      ),
    ).rejects.toThrow(/no model configured/);
  });
});
