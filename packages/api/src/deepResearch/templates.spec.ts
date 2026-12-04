import {
  RESEARCH_TEMPLATES,
  RESEARCH_TEMPLATE_IDS,
  composeResearchBrief,
  resolveResearchTemplate,
} from './templates';

describe('research templates', () => {
  it('ships all four templates the plan approved', () => {
    expect(RESEARCH_TEMPLATE_IDS.sort()).toEqual(['academic', 'competitor', 'market', 'policy']);
  });

  it('gives every template ordered sections and evidence rules', () => {
    for (const id of RESEARCH_TEMPLATE_IDS) {
      const template = RESEARCH_TEMPLATES[id];
      expect(template.sections.length).toBeGreaterThanOrEqual(6);
      expect(template.guidance.length).toBeGreaterThan(80);
      expect(template.label.length).toBeGreaterThan(0);
    }
  });

  it('falls back to market for an unknown or missing id instead of throwing', () => {
    expect(resolveResearchTemplate('nonsense').id).toBe('market');
    expect(resolveResearchTemplate(undefined).id).toBe('market');
    expect(resolveResearchTemplate(null).id).toBe('market');
  });

  it('resolves a known id', () => {
    expect(resolveResearchTemplate('policy').id).toBe('policy');
  });
});

describe('composeResearchBrief', () => {
  it('carries the question, the numbered sections and the evidence rules', () => {
    const brief = composeResearchBrief({ topic: 'Indian EV charging', templateId: 'market' });

    expect(brief).toContain('Research question: Indian EV charging');
    expect(brief).toContain('1. Market definition and scope');
    expect(brief).toContain('6. Outlook and open questions');
    expect(brief).toContain('Evidence rules:');
    expect(brief).toContain('Give the year and currency of every number');
  });

  it('asks for a stated gap rather than a filled one', () => {
    const brief = composeResearchBrief({ topic: 'x', templateId: 'academic' });
    expect(brief).toContain('say so and explain what is missing');
  });

  it('trims the topic so a stray newline cannot break the brief', () => {
    const brief = composeResearchBrief({ topic: '  space topic  ', templateId: 'policy' });
    expect(brief).toContain('Research question: space topic\n');
  });

  it('uses the market template when none is given', () => {
    expect(composeResearchBrief({ topic: 'x' })).toContain('Report type: Market');
  });
});
