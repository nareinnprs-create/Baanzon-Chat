import {
  BANK_DPR_TEMPLATES,
  computeFinancials,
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
      expect(template.sections.length).toBeGreaterThanOrEqual(8);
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

  it('generates a bank-specific DPR with sections, checklist and financial summary', () => {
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
    const annexures = result.sections.find((section) => section.id === 'annexures');
    expect(annexures?.content).toContain('Document checklist');
    expect(result.checklist.some((item) => item.includes('PNB'))).toBe(true);
    expect(result.financialSummary.year1RevenueInr).toBeGreaterThan(0);
    expect(result.financialSummary.dscrNote).toContain('not estimated here');
    expect(result.businessPlan.financials).not.toBeNull();
    expect(result.disclaimer).toContain('Detailed Project Report draft');

    const noFinancials = generateBankDpr({
      templateId: 'hdfc-bank',
      idea: IDEA,
      includeFinancials: false,
    });
    expect(noFinancials.financialSummary.year1RevenueInr).toBeNull();
    expect(
      noFinancials.sections.find((section) => section.id === 'loan_requirement_repayment')?.content,
    ).toContain('Financials are excluded');
  });
});

describe('financial model CSV/JSON export (E7)', () => {
  it('exports projections as CSV with deterministic columns and rows', () => {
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
      'year,units,revenue_inr,variable_costs_inr,gross_profit_inr,marketing_inr,fixed_costs_inr,ebitda_inr,margin_pct',
    );
    expect(lines).toHaveLength(4);
    expect(lines[1].split(',')).toHaveLength(9);
    expect(lines[1].startsWith('1,1200,598800,240000,358800,')).toBe(true);

    const exported = exportFinancialModel({ financials, format: 'csv' });
    expect(exported).toMatchObject({ format: 'csv', rowCount: 3 });
    expect(exported.content).toBe(csv);
  });

  it('exports JSON and validates format/financials', () => {
    const exported = exportFinancialModelFromInput({
      idea: IDEA,
      priceInr: 499,
      monthlyUnitsYear1: 100,
      format: 'json',
    });
    expect(exported.format).toBe('json');
    expect(exported.rowCount).toBe(3);
    const parsed = JSON.parse(exported.content);
    expect(parsed.currency).toBe('INR');
    expect(parsed.projections).toHaveLength(3);
    expect(parsed.unitEconomics.priceInr).toBe(499);

    expect(exportFinancialModelFromInput({ idea: IDEA }).format).toBe('json');
    expect(() => exportFinancialModel({ financials: undefined as never })).toThrow(
      'financials with projections is required',
    );
    expect(() => exportFinancialModel({ financials: parsed, format: 'xml' })).toThrow(
      "format must be 'csv' or 'json'",
    );
  });
});
