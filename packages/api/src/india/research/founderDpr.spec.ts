import {
  BANK_DPR_TEMPLATES,
  computeFinancials,
  estimateBankDprLoan,
  exportFinancialModel,
  exportFinancialModelFromInput,
  financialModelToCsv,
  generateBankDpr,
  getBankDprTemplate,
  listBankDprTemplates,
} from './index';

const IDEA = 'A UPI based accounting and GST invoicing app for kirana shops in Pune.';

describe('bank-wise DPR templates (E7)', () => {
  it('exposes distinct bank templates and resolves ids/aliases', () => {
    const templates = listBankDprTemplates();
    expect(templates.length).toBeGreaterThanOrEqual(5);
    expect(templates.map((template) => template.id)).toEqual(
      expect.arrayContaining([
        'sbi',
        'pnb',
        'bank-of-baroda',
        'canara-bank',
        'union-bank',
        'hdfc-bank',
      ]),
    );
    for (const template of templates) {
      expect(template.sections.length).toBeGreaterThanOrEqual(10);
      expect(template.sections.map((section) => section.id)).toContain('dscr_statement');
      expect(template.documents.length).toBeGreaterThanOrEqual(5);
      expect(template.notes.length).toBeGreaterThan(0);
    }
    expect(getBankDprTemplate().id).toBe('sbi');
    expect(getBankDprTemplate('PNB').id).toBe('pnb');
    expect(getBankDprTemplate('Bank of Baroda').id).toBe('bank-of-baroda');
    expect(getBankDprTemplate('hdfc').id).toBe('hdfc-bank');
    expect(() => getBankDprTemplate('unknown-bank')).toThrow('Unknown bank DPR template');
    expect(BANK_DPR_TEMPLATES.every((template) => template.focus.length > 0)).toBe(true);
  });

  it('generates a bank-specific DPR with sections, checklist and estimated DSCR', () => {
    const result = generateBankDpr({
      bank: 'pnb',
      idea: IDEA,
      priceInr: 499,
      monthlyUnitsYear1: 200,
      fixedCostsMonthly: 80000,
    });
    expect(result.templateId).toBe('pnb');
    expect(result.bank).toBe('Punjab National Bank');
    expect(result.title).toContain('PNB DPR');
    expect(result.currency).toBe('INR');
    expect(result.sections.map((section) => section.id)).toContain('loan_requirement_repayment');
    const loanSection = result.sections.find(
      (section) => section.id === 'loan_requirement_repayment',
    );
    expect(loanSection?.content).toContain('Funding ask');
    expect(loanSection?.content).toContain('Estimated loan');
    expect(loanSection?.content).toContain('monthly EMIs');
    const dscrSection = result.sections.find((section) => section.id === 'dscr_statement');
    expect(dscrSection?.content).toContain('Estimated repayment & DSCR');
    expect(dscrSection?.content).toContain('Average DSCR');
    const annexures = result.sections.find((section) => section.id === 'annexures');
    expect(annexures?.content).toContain('Document checklist');
    expect(result.checklist.some((item) => item.includes('PNB'))).toBe(true);
    expect(result.financialSummary.year1RevenueInr).toBeGreaterThan(0);
    expect(result.financialSummary.dscrNote).toContain('Estimated DSCR (planning)');
    expect(result.financialSummary.dscrNote).not.toContain('not estimated');
    expect(result.financialSummary.loanAmountInr).toBeGreaterThan(0);
    expect(result.financialSummary.annualInterestRatePct).toBe(11.5);
    expect(result.financialSummary.tenureMonths).toBe(60);
    expect(result.financialSummary.moratoriumMonths).toBe(6);
    expect(result.financialSummary.monthlyEmiInr).toBeGreaterThan(0);
    expect(result.financialSummary.year1DebtServiceInr).toBeGreaterThan(0);
    expect(result.financialSummary.year1Dscr).toEqual(expect.any(Number));
    expect(result.financialSummary.averageDscr).toEqual(expect.any(Number));
    expect(result.financialSummary.minimumDscr).toEqual(expect.any(Number));
    expect(result.financialSummary.totalInterestInr).toBeGreaterThan(0);
    expect(result.loanEstimate).not.toBeNull();
    expect(result.loanEstimate?.yearly).toHaveLength(3);
    expect(result.loanEstimate?.yearly[0]).toMatchObject({
      year: 1,
      dscrComfortable: expect.any(Boolean),
    });
    expect(result.loanEstimate?.yearly[0].debtServiceInr).toBe(
      (result.loanEstimate?.yearly[0].principalInr ?? 0) +
        (result.loanEstimate?.yearly[0].interestInr ?? 0),
    );
    expect(result.loanEstimate?.assumptions.join(' ')).toContain('DSCR');
    expect(result.loanEstimate?.disclaimer).toContain('lender sanction letter');
    expect(result.businessPlan.financials).not.toBeNull();
    expect(result.disclaimer).toContain('Detailed Project Report draft');

    const noFinancials = generateBankDpr({
      templateId: 'hdfc-bank',
      idea: IDEA,
      includeFinancials: false,
    });
    expect(noFinancials.financialSummary.year1RevenueInr).toBeNull();
    expect(noFinancials.financialSummary.dscrNote).toContain('not estimated');
    expect(noFinancials.financialSummary.loanAmountInr).toBeNull();
    expect(noFinancials.loanEstimate).toBeNull();
    expect(
      noFinancials.sections.find((section) => section.id === 'loan_requirement_repayment')?.content,
    ).toContain('Financials are excluded');
  });

  it('estimates loan repayment and DSCR deterministically from inputs', () => {
    const financials = computeFinancials({
      idea: IDEA,
      priceInr: 1000,
      monthlyUnitsYear1: 100,
      variableCostPerUnit: 400,
      fixedCostsMonthly: 10000,
      marketingPctOfRevenue: 0,
      fundingAskInr: 240000,
    });
    const zeroInterest = estimateBankDprLoan({
      financials,
      loanAmountInr: 120000,
      interestRatePct: 0,
      tenureMonths: 12,
      moratoriumMonths: 0,
    });
    expect(zeroInterest.annualInterestRatePct).toBe(0);
    expect(zeroInterest.monthlyEmiInr).toBe(10000);
    expect(zeroInterest.totalInterestInr).toBe(0);
    expect(zeroInterest.totalRepaymentInr).toBe(120000);
    expect(zeroInterest.yearly[0]).toMatchObject({
      year: 1,
      openingBalanceInr: 120000,
      principalInr: 120000,
      interestInr: 0,
      debtServiceInr: 120000,
      closingBalanceInr: 0,
    });
    expect(zeroInterest.yearly[0].dscr).toBeCloseTo(
      financials.projections[0].ebitdaInr / 120000,
      2,
    );
    expect(zeroInterest.yearly[1]).toMatchObject({
      year: 2,
      principalInr: 0,
      interestInr: 0,
      debtServiceInr: 0,
      dscr: null,
    });

    const withMoratorium = estimateBankDprLoan({
      financials,
      loanAmountInr: 120000,
      annualInterestRatePct: 12,
      tenureMonths: 24,
      moratoriumMonths: 6,
    });
    expect(withMoratorium.repaymentMonths).toBe(18);
    expect(withMoratorium.moratoriumMonthlyInterestInr).toBe(1200);
    expect(withMoratorium.monthlyEmiInr).toBeGreaterThan(1200);
    expect(withMoratorium.totalInterestInr).toBeGreaterThan(0);
    expect(withMoratorium.totalRepaymentInr).toBe(
      withMoratorium.loanAmountInr + withMoratorium.totalInterestInr,
    );
    expect(withMoratorium.yearly[0].interestInr).toBeGreaterThan(0);
    expect(withMoratorium.yearly[0].principalInr).toBeGreaterThan(0);
    expect(withMoratorium.yearly[2].closingBalanceInr).toBe(0);
    expect(withMoratorium.minimumDscrYear).not.toBeNull();

    const zeroLoan = estimateBankDprLoan({
      financials: { ...financials, fundingAsk: { ...financials.fundingAsk, amountInr: 0 } },
    });
    expect(zeroLoan.loanAmountInr).toBe(0);
    expect(zeroLoan.monthlyEmiInr).toBe(0);
    expect(zeroLoan.averageDscr).toBeNull();
    expect(zeroLoan.minimumDscr).toBeNull();
    expect(zeroLoan.dscrComfortable).toBeNull();
  });
});

describe('financial model CSV/JSON export (E7)', () => {
  it('exports projections plus interest/principal/debt-service/DSCR columns', () => {
    const financials = computeFinancials({
      idea: IDEA,
      priceInr: 499,
      monthlyUnitsYear1: 100,
      growthRate: 0.5,
      variableCostPerUnit: 200,
      fixedCostsMonthly: 50000,
    });
    const csv = financialModelToCsv(financials);
    const lines = csv.split('\n');
    expect(lines[0]).toBe(
      'year,units,revenue_inr,variable_costs_inr,gross_profit_inr,marketing_inr,fixed_costs_inr,ebitda_inr,margin_pct,principal_inr,interest_inr,debt_service_inr,dscr',
    );
    expect(lines).toHaveLength(4);
    const firstRow = lines[1].split(',');
    expect(firstRow).toHaveLength(13);
    expect(lines[1].startsWith('1,1200,598800,240000,358800,')).toBe(true);
    expect(Number(firstRow[9])).toBeGreaterThan(0);
    expect(Number(firstRow[10])).toBeGreaterThan(0);
    expect(Number(firstRow[11])).toBe(Number(firstRow[9]) + Number(firstRow[10]));
    expect(Number.isFinite(Number(firstRow[12]))).toBe(true);

    const exported = exportFinancialModel({
      financials,
      format: 'csv',
      loan: { loanAmountInr: 200000, interestRatePct: 10, tenureMonths: 24, moratoriumMonths: 0 },
    });
    expect(exported).toMatchObject({ format: 'csv', rowCount: 3 });
    const customRow = exported.content.split('\n')[1].split(',');
    expect(Number(customRow[9])).toBeGreaterThan(0);
    expect(Number(customRow[12])).toBeCloseTo(
      Number(financials.projections[0].ebitdaInr) / (Number(customRow[9]) + Number(customRow[10])),
      1,
    );
  });

  it('exports JSON with loanEstimate and validates format/financials', () => {
    const exported = exportFinancialModelFromInput({
      idea: IDEA,
      priceInr: 499,
      monthlyUnitsYear1: 100,
      loanAmountInr: 150000,
      interestRatePct: 9.5,
      tenureMonths: 36,
      moratoriumMonths: 3,
      format: 'json',
    });
    expect(exported.format).toBe('json');
    expect(exported.rowCount).toBe(3);
    const parsed = JSON.parse(exported.content);
    expect(parsed.currency).toBe('INR');
    expect(parsed.projections).toHaveLength(3);
    expect(parsed.unitEconomics.priceInr).toBe(499);
    expect(parsed.loanEstimate).toMatchObject({
      loanAmountInr: 150000,
      annualInterestRatePct: 9.5,
      tenureMonths: 36,
      moratoriumMonths: 3,
      repaymentMonths: 33,
    });
    expect(parsed.loanEstimate.monthlyEmiInr).toBeGreaterThan(0);
    expect(parsed.loanEstimate.yearly).toHaveLength(3);
    expect(parsed.loanEstimate.yearly[0].dscr).toEqual(expect.any(Number));

    expect(exportFinancialModelFromInput({ idea: IDEA }).format).toBe('json');
    expect(() => exportFinancialModel({ financials: undefined as never })).toThrow(
      'financials with projections is required',
    );
    expect(() => exportFinancialModel({ financials: parsed, format: 'xml' })).toThrow(
      "format must be 'csv' or 'json'",
    );
  });
});
