import {
  computeFinancials,
  detectSector,
  formatInr,
  generateBusinessPlan,
  getSchemeCatalog,
  matchSchemes,
  validateIdea,
} from './founder';

describe('idea validator', () => {
  it('detects Indian sectors and formats INR', () => {
    expect(detectSector('A UPI lending app for kirana shops')).toBe('fintech');
    expect(detectSector('Solar rooftop marketplace')).toBe('cleantech');
    expect(detectSector('Something vague')).toBe('general');
    expect(formatInr(250000)).toBe('₹2.5 lakh');
    expect(formatInr(12000000000)).toBe('₹1,200 crore');
    expect(formatInr(50000)).toBe('₹50,000');
  });

  it('sizes TAM/SAM/SOM from inputs with assumptions and recommendation', () => {
    const result = validateIdea({
      idea: 'A WhatsApp and UPI based accounting app for small kirana shops in India that solves GST invoicing pain.',
      market: {
        location: 'Pune, Maharashtra',
        tamInr: 10000000000,
        samInr: 1000000000,
        somInr: 50000000,
        averagePriceInr: 499,
      },
      currency: 'USD',
    });
    expect(result.sector.key).toBe('fintech');
    expect(result.currency).toBe('INR');
    expect(result.marketSizing).toMatchObject({
      tamInr: 10000000000,
      samInr: 1000000000,
      somInr: 50000000,
    });
    expect(result.marketSizing.formatted.tam).toContain('crore');
    expect(result.marketSizing.assumptions.some((item) => item.includes('USD'))).toBe(true);
    expect(result.competitors.categories.map((item) => item.type)).toEqual([
      'direct',
      'adjacent',
      'unorganized_local',
      'substitutes',
      'government_cooperative',
    ]);
    expect(result.customerInterviewQuestions).toHaveLength(10);
    expect(result.pricing.suggestions).toHaveLength(3);
    expect(result.pricing.recommendedPriceInr).toBe(499);
    expect(result.pricing.suggestions.map((item) => item.priceInr)).toEqual([200, 499, 998]);
    expect(result.risks.length).toBeGreaterThanOrEqual(5);
    expect(result.scorecard.total).toBeGreaterThan(50);
    expect(result.scorecard.total).toBeLessThanOrEqual(100);
    expect(['GO', 'CONDITIONAL_GO', 'NO_GO']).toContain(result.recommendation.verdict);
    expect(result.recommendation.missingInfo).not.toContain(
      'market details (location, target segment, TAM/SAM/SOM or customer count and price)',
    );
    expect(result.disclaimer).toContain('Not investment, legal or tax advice');
  });

  it('derives TAM from customer count and price and uses rural SAM share', () => {
    const result = validateIdea({
      idea: 'Rural farm advisory app for farmers',
      market: { location: 'rural Bihar', customerCount: 100000, averagePriceInr: 1000 },
    });
    expect(result.sector.key).toBe('agritech');
    expect(result.marketSizing.tamInr).toBe(100000000);
    expect(result.marketSizing.samInr).toBe(8000000);
    expect(result.marketSizing.somInr).toBe(160000);
    expect(result.marketSizing.assumptions.some((item) => item.includes('rural'))).toBe(true);
  });

  it('gives a vague idea a lower score and lists missing info', () => {
    const vague = validateIdea({ idea: 'coffee shop' });
    const detailed = validateIdea({
      idea: 'A WhatsApp and UPI based platform for tier-2 kirana shops in India solving slow manual billing and inventory tracking with AI demand forecasts.',
      market: { location: 'Jaipur', targetSegment: 'kirana shops', averagePriceInr: 599 },
      team: 'Two founders with 8 years retail experience',
    });
    expect(vague.scorecard.total).toBeLessThan(detailed.scorecard.total);
    expect(vague.recommendation.missingInfo.length).toBeGreaterThan(2);
    expect(vague.scorecard.criteria).toHaveLength(7);
    expect(vague.recommendation.nextSteps.length).toBeGreaterThan(0);
  });
});

describe('financial projections', () => {
  it('computes unit economics, 3-year projections, break-even and funding ask', () => {
    const result = computeFinancials({
      idea: 'SaaS billing tool for MSMEs',
      priceInr: 1000,
      monthlyUnitsYear1: 100,
      growthRate: 0.5,
      variableCostPerUnit: 300,
      fixedCostsMonthly: 50000,
      marketingPctOfRevenue: 0.1,
    });
    expect(result.currency).toBe('INR');
    expect(result.unitEconomics).toMatchObject({
      priceInr: 1000,
      variableCostPerUnitInr: 300,
      contributionMarginInr: 700,
      contributionMarginPct: 70,
      cacInr: 1500,
      ltvInr: 8400,
      ltvToCac: 5.6,
      paybackMonths: 2.1,
    });
    expect(result.projections).toHaveLength(3);
    expect(result.projections[0]).toMatchObject({
      year: 1,
      units: 1200,
      revenueInr: 1200000,
      variableCostsInr: 360000,
      grossProfitInr: 840000,
      marketingInr: 120000,
      fixedCostsInr: 600000,
      ebitdaInr: 120000,
      marginPct: 10,
    });
    expect(result.projections[1].units).toBe(1800);
    expect(result.breakEven).toEqual({
      monthlyFixedCostsInr: 50000,
      breakEvenUnitsPerMonth: 72,
      breakEvenRevenueInr: 72000,
    });
    expect(result.fundingAsk.amountInr).toBe(0);
    expect(result.fundingAsk.useOfFunds.reduce((sum, item) => sum + item.pct, 0)).toBe(100);
  });

  it('computes a funding ask and runway for a cash-burning plan', () => {
    const result = computeFinancials({
      idea: 'D2C fashion brand',
      priceInr: 500,
      monthlyUnitsYear1: 50,
      variableCostPerUnit: 400,
      fixedCostsMonthly: 100000,
      marketingPctOfRevenue: 0.2,
      growthRate: 0,
      fundingAskInr: 2000000,
    });
    expect(result.unitEconomics.contributionMarginInr).toBe(100);
    expect(result.breakEven.breakEvenUnitsPerMonth).toBe(1000);
    const defaultAsk = computeFinancials({
      idea: 'D2C fashion brand',
      priceInr: 500,
      monthlyUnitsYear1: 50,
      variableCostPerUnit: 400,
      fixedCostsMonthly: 100000,
      marketingPctOfRevenue: 0.2,
      growthRate: 0,
    });
    expect(defaultAsk.fundingAsk.amountInr).toBeGreaterThan(0);
    expect(result.fundingAsk.amountInr).toBe(2000000);
    expect(result.fundingAsk.runwayMonths).toBeGreaterThan(0);
    expect(result.assumptions.length).toBeGreaterThan(0);
  });
});

describe('business plan', () => {
  it('generates all DPR sections with financials by default', () => {
    const plan = generateBusinessPlan({
      idea: 'A tiffin subscription service for students in Pune with UPI payments',
      market: { location: 'Pune', averagePriceInr: 1999 },
      team: 'Asha Rao (operations) and Vikram Singh (growth)',
    });
    expect(plan.sections.map((section) => section.id)).toEqual([
      'executive_summary',
      'problem',
      'solution',
      'market',
      'product',
      'business_model',
      'marketing',
      'operations',
      'team',
      'financials',
      'funding_ask',
      'risks',
      'milestones',
    ]);
    expect(plan.financials).not.toBeNull();
    expect(plan.validation.sector.key).toBe('foodtech');
    const financialSection = plan.sections.find((section) => section.id === 'financials');
    expect(financialSection?.content).toContain('Unit economics');
    const fundingSection = plan.sections.find((section) => section.id === 'funding_ask');
    expect(fundingSection?.content).toContain('Funding ask');
    expect(plan.title).toContain('Business Plan');
  });

  it('omits financials when includeFinancials is false', () => {
    const plan = generateBusinessPlan({ idea: 'Edtech exam prep app', includeFinancials: false });
    expect(plan.financials).toBeNull();
    const financialSection = plan.sections.find((section) => section.id === 'financials');
    expect(financialSection?.content).toContain('excluded');
  });
});

describe('scheme matcher', () => {
  it('returns the real Indian scheme catalog', () => {
    const catalog = getSchemeCatalog();
    const ids = catalog.map((scheme) => scheme.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'startup_india',
        'mudra_shishu',
        'mudra_kishore',
        'mudra_tarun',
        'pmegp',
        'standup_india',
        'msme_udyam',
        'cgtmse',
        'pm_vishwakarma',
        'state_startup_policy',
      ]),
    );
    expect(catalog.length).toBe(10);
    catalog[0].benefits.push('mutated');
    expect(getSchemeCatalog()[0].benefits).not.toContain('mutated');
  });

  it('matches MUDRA bands, Standup India, Udyam and PM Vishwakarma', () => {
    const result = matchSchemes({
      entityType: 'pvt_ltd',
      age: 30,
      gender: 'female',
      category: 'sc',
      state: 'Maharashtra',
      sector: 'handicraft textile artisan',
      stage: 'idea',
      loanAmountInr: 1000000,
      investmentInr: 1500000,
      turnoverInr: 0,
      yearsInOperation: 0,
    });
    const byId = Object.fromEntries(result.matches.map((item) => [item.id, item]));
    expect(byId.mudra_shishu.status).toBe('not_eligible');
    expect(byId.mudra_kishore.status).toBe('not_eligible');
    expect(byId.mudra_tarun.status).toBe('eligible');
    expect(byId.standup_india.status).toBe('eligible');
    expect(byId.msme_udyam.status).toBe('eligible');
    expect(byId.pm_vishwakarma.status).toBe('eligible');
    expect(byId.state_startup_policy.status).toBe('needs_info');
    expect(byId.state_startup_policy.missing).toContain('registration in state');
    expect(result.summary.eligible).toBeGreaterThanOrEqual(3);
    expect(result.matches[0].status).toBe('eligible');
    expect(result.matches[result.matches.length - 1].status).toBe('not_eligible');
  });

  it('returns missing info and rejection reasons for incomplete profiles', () => {
    const result = matchSchemes({});
    const byId = Object.fromEntries(result.matches.map((item) => [item.id, item]));
    expect(byId.startup_india.status).toBe('needs_info');
    expect(byId.startup_india.missing).toEqual(
      expect.arrayContaining([
        'entityType',
        'yearsInOperation (or incorporation year)',
        'turnoverInr',
      ]),
    );
    expect(byId.mudra_shishu.status).toBe('needs_info');
    expect(byId.mudra_shishu.missing).toContain('loanAmountInr / fundingNeedInr');
    expect(byId.standup_india.status).toBe('needs_info');
    expect(byId.state_startup_policy.missing).toEqual(['state']);
    expect(result.summary.needsInfo).toBeGreaterThan(0);
  });

  it('rejects ineligible profiles with explicit reasons', () => {
    const result = matchSchemes({
      entityType: 'pvt_ltd',
      age: 45,
      gender: 'male',
      category: 'general',
      state: 'Delhi',
      sector: 'software saas',
      stage: 'operating',
      yearsInOperation: 12,
      turnoverInr: 2000000000,
      investmentInr: 1000000,
      loanAmountInr: 60000000,
      udyamRegistered: true,
    });
    const byId = Object.fromEntries(result.matches.map((item) => [item.id, item]));
    expect(byId.startup_india.status).toBe('not_eligible');
    expect(byId.standup_india.status).toBe('not_eligible');
    expect(byId.mudra_tarun.status).toBe('not_eligible');
    expect(byId.cgtmse.status).toBe('not_eligible');
    expect(byId.pmegp.status).toBe('not_eligible');
    expect(byId.msme_udyam.status).toBe('eligible');
    expect(byId.state_startup_policy.status).toBe('likely');
    expect(byId.standup_india.reasons.join(' ')).toContain('SC/ST or woman');
  });

  it('adds match scores, per-scheme documents and a deduplicated checklist', () => {
    const result = matchSchemes({
      entityType: 'pvt_ltd',
      age: 30,
      gender: 'female',
      category: 'sc',
      state: 'Maharashtra',
      sector: 'handicraft textile artisan',
      stage: 'idea',
      loanAmountInr: 1000000,
      investmentInr: 1500000,
      turnoverInr: 0,
      yearsInOperation: 0,
    });
    const byId = Object.fromEntries(result.matches.map((item) => [item.id, item]));
    expect(byId.mudra_tarun).toMatchObject({ status: 'eligible', matchScore: 100 });
    expect(byId.state_startup_policy).toMatchObject({ status: 'needs_info', matchScore: 45 });
    expect(byId.mudra_shishu).toMatchObject({ status: 'not_eligible', matchScore: 0 });
    expect(byId.startup_india.documents).toEqual(
      expect.arrayContaining(['Certificate of incorporation / LLP registration']),
    );
    expect(byId.state_startup_policy.documents).toEqual(
      expect.arrayContaining(['State startup registration or nodal agency form']),
    );
    const startupChecklist = result.checklist.find(
      (item) => item.document === 'Certificate of incorporation / LLP registration',
    );
    expect(startupChecklist?.schemes).toContain('Startup India (DPIIT Recognition)');
    expect(result.checklist.some((item) => item.document.includes('Udyam registration'))).toBe(
      true,
    );
    // Documents from not_eligible schemes (e.g. MUDRA Shishu-only docs) are still covered by
    // eligible siblings; verify a not-eligible-only doc is excluded.
    const rejectedOnly = matchSchemes({
      entityType: 'proprietorship',
      age: 45,
      gender: 'male',
      category: 'general',
      state: 'Delhi',
      sector: 'software saas',
      stage: 'operating',
      yearsInOperation: 12,
      turnoverInr: 2000000000,
      investmentInr: 1000000,
      loanAmountInr: 60000000,
      udyamRegistered: true,
    });
    const rejectedDocs = rejectedOnly.matches
      .filter((item) => item.status === 'not_eligible')
      .flatMap((item) => item.documents);
    const includedDocs = new Set(rejectedOnly.checklist.map((item) => item.document));
    const excludedDocs = rejectedDocs.filter((doc) => !includedDocs.has(doc));
    expect(excludedDocs.length).toBeGreaterThan(0);
    expect(excludedDocs.every((doc) => !includedDocs.has(doc))).toBe(true);
  });
});
