import {
  computeFinancials,
  formatInr,
  generateBusinessPlan,
  type BusinessPlanInput,
  type BusinessPlanResult,
  type FinancialInput,
  type FinancialResult,
} from './founder';

/* ------------------------------------------------------------------ */
/* E7: Bank-wise DPR templates                                          */
/* ------------------------------------------------------------------ */

export interface BankDprSection {
  id: string;
  title: string;
  guidance: string;
}

export interface BankDprTemplate {
  id: string;
  bank: string;
  shortName: string;
  title: string;
  focus: string;
  sections: BankDprSection[];
  documents: string[];
  notes: string[];
  disclaimer: string;
}

const DPR_DISCLAIMER =
  'Template-generated Detailed Project Report draft with deterministic planning assumptions. Bank formats, eligibility, interest rates, security and subsidy rules change; verify with the branch/lender and a qualified professional before submission.';

function baseSections(extra: Partial<Record<string, string>> = {}): BankDprSection[] {
  const section = (id: string, title: string, guidance: string): BankDprSection => ({
    id,
    title,
    guidance: extra[id] ?? guidance,
  });
  return [
    section(
      'executive_summary',
      'Executive Summary',
      'Promoter, entity, project, product/service, total project cost, loan ask and key financial indicators.',
    ),
    section(
      'promoter_profile',
      'Promoter & Entity Profile',
      'KYC, educational/professional background, business experience, existing units, CIBIL/credit history and shareholding.',
    ),
    section(
      'project_description',
      'Project Description',
      'Location, product/service, capacity, target customers, stage of implementation and regulatory registrations (GST/Udyam).',
    ),
    section(
      'market_and_competition',
      'Market & Competition',
      'Target market, demand drivers, competitors, pricing and customer acquisition plan with evidence from primary research.',
    ),
    section(
      'technical_operations',
      'Technical & Operations Plan',
      'Premises, machinery/software, suppliers, staffing, production/delivery process and working-capital cycle.',
    ),
    section(
      'financial_projections',
      'Financial Projections & DSCR',
      '3-year revenue, costs, EBITDA, unit economics, break-even and debt-service coverage assumptions.',
    ),
    section(
      'dscr_statement',
      'DSCR & Repayment Capacity',
      'Year-wise estimated interest, principal, debt service and DSCR from projected EBITDA; attach the lender CMA schedule.',
    ),
    section(
      'loan_requirement_repayment',
      'Loan Requirement & Repayment',
      'Total project cost, promoter contribution/margin money, loan amount, moratorium and proposed repayment schedule.',
    ),
    section(
      'security_and_guarantee',
      'Security & Guarantee',
      'Primary security, collateral, CGTMSE/guarantee cover eligibility and insurance of assets.',
    ),
    section(
      'risk_analysis',
      'Risk Analysis & Mitigation',
      'Demand, execution, regulatory, working-capital and concentration risks with mitigants and sensitivity.',
    ),
    section(
      'annexures',
      'Annexures & Document Checklist',
      'Attach KYC, registration, quotations, financial statements/ITR, bank statements, licences and proof of contribution.',
    ),
  ];
}

const COMMON_DOCUMENTS = [
  'Promoter KYC (PAN, Aadhaar, address proof) and photograph',
  'Udyam/MSME registration and GST registration (if applicable)',
  'Entity proof (proprietorship declaration / partnership deed / LLP / incorporation documents)',
  'Last 2 years ITR and financial statements, and 12-month bank statements',
  'Quotations for machinery/equipment/software or lease agreement for premises',
  'Detailed project report with 3-year financial projections and CMA data',
  'Proof of promoter contribution/margin money',
  'Licences/registrations relevant to the business (FSSAI, Shop & Establishment, etc.)',
];

export const BANK_DPR_TEMPLATES: BankDprTemplate[] = [
  {
    id: 'sbi',
    bank: 'State Bank of India',
    shortName: 'SBI',
    title: 'SBI SME / Mudra Detailed Project Report',
    focus: 'SME term loan, Mudra (Shishu/Kishore/Tarun) and CGTMSE-backed proposals.',
    sections: baseSections({
      security_and_guarantee:
        'SBI SME/Mudra: CGTMSE cover up to the scheme ceiling, primary hypothecation of assets, and collateral as per sanctioned limits.',
      loan_requirement_repayment:
        'Show total project cost, promoter margin (typically 10-25% depending on scheme), Mudra slab if applicable and monthly EMI/repayment schedule.',
      dscr_statement:
        'SBI SME/Mudra appraisal: show year-wise DSCR and keep average DSCR at or above the bank benchmark (commonly 1.5x+) with a sensitivity case.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'Mudra loan declaration/eligibility proof if applying under Shishu/Kishore/Tarun',
      'CGTMSE eligibility details or existing guarantee cover reference',
    ],
    notes: [
      'SBI branches may request CMA data in the bank format for limits above Mudra slabs.',
      'Mention nearest SBI branch, district and MSME cluster if applicable.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
  {
    id: 'pnb',
    bank: 'Punjab National Bank',
    shortName: 'PNB',
    title: 'PNB MSME / Mudra Detailed Project Report',
    focus: 'PNB MSME term loan, Mudra and Stand-Up India proposals.',
    sections: baseSections({
      promoter_profile:
        'PNB MSME: include promoter credit history, existing banking relationships and category (SC/ST/Woman/Minority/OBC) for scheme benefits.',
      loan_requirement_repayment:
        'Present total cost, promoter contribution, term loan and working capital separately with drawing power and repayment moratorium.',
      dscr_statement:
        'PNB MSME appraisal: include year-wise DSCR, moratorium impact and sensitivity to a 10% revenue shortfall.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'PNB loan application / scheme checklist if provided by branch',
      'Stand-Up India or special-category proof if claiming scheme benefit',
    ],
    notes: [
      'PNB may require stock/book-debt statements where working capital is included.',
      'Add branch name and district for hand-off to the nearest MSME branch.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
  {
    id: 'bank-of-baroda',
    bank: 'Bank of Baroda',
    shortName: 'BoB',
    title: 'Bank of Baroda MSME Detailed Project Report',
    focus: 'Baroda MSME term loan, Baroda Mudra and working-capital proposals.',
    sections: baseSections({
      technical_operations:
        'Bank of Baroda MSME: cover machinery/equipment quotations, supplier terms, power/utility needs and working-capital holding period.',
      financial_projections:
        'Include 3-year projections, break-even, DSCR and sensitivity for a 10% revenue shortfall as part of the appraisal note.',
      dscr_statement:
        'Bank of Baroda appraisal: reconcile estimated debt service with the proposed repayment schedule and flag any year below 1.5x DSCR.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'Baroda MSME application form/checklist from branch if available',
      'Supplier quotations with GST and delivery timelines',
    ],
    notes: [
      'BoB appraisal typically expects CMA data for limits above the micro/Mudra slabs.',
      'Highlight digital/UPI collection flow and cash-flow visibility.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
  {
    id: 'canara-bank',
    bank: 'Canara Bank',
    shortName: 'Canara',
    title: 'Canara Bank MSME Detailed Project Report',
    focus: 'Canara MSME term loan, Mudra and CGTMSE-backed proposals.',
    sections: baseSections({
      security_and_guarantee:
        'Canara Bank: state primary security (hypothecation/mortgage), collateral and CGTMSE guarantee cover with insurance of assets.',
      risk_analysis:
        'Canara Bank appraisal: add repayment sensitivity to a 10-15% revenue drop and key-man/execution risk mitigants.',
      dscr_statement:
        'Canara Bank appraisal: show DSCR for each repayment year, including the interest-only moratorium period and post-moratorium EMIs.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'Canara Bank scheme checklist/application if provided by branch',
      'CGTMSE consent/guarantee details where applicable',
    ],
    notes: [
      'Include district/state and whether the unit falls under a priority-sector category.',
      'Attach lease/ownership documents for premises and machinery.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
  {
    id: 'union-bank',
    bank: 'Union Bank of India',
    shortName: 'Union Bank',
    title: 'Union Bank MSME Detailed Project Report',
    focus: 'Union Bank MSME term loan, Mudra and Stand-Up India proposals.',
    sections: baseSections({
      market_and_competition:
        'Union Bank MSME: substantiate demand with local market data, customer interviews and competitor pricing.',
      loan_requirement_repayment:
        'Show promoter margin money, loan ask, moratorium and repayment schedule aligned to projected cash flows.',
      dscr_statement:
        'Union Bank MSME appraisal: align repayment moratorium with projected cash flows and explain any DSCR year below 1.5x.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'Union Bank application/scheme checklist if provided by branch',
      'Stand-Up India or Mudra eligibility proof if applicable',
    ],
    notes: [
      'Mention whether the proposal is a fresh loan or enhancement of an existing facility.',
      'Add expected employment generation and local economic impact for priority-sector review.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
  {
    id: 'hdfc-bank',
    bank: 'HDFC Bank',
    shortName: 'HDFC',
    title: 'HDFC Bank MSME Business Loan / DPR',
    focus: 'HDFC Bank MSME business loans, working-capital and term-loan proposals.',
    sections: baseSections({
      promoter_profile:
        'HDFC Bank MSME: include promoter experience, KYC, GST/banking turnover history and existing obligations.',
      financial_projections:
        'Include 3-year projections, banking turnover analysis, EBITDA, DSCR and working-capital requirement assessment.',
      dscr_statement:
        'HDFC Bank MSME appraisal: relate estimated EMI/debt service to banking turnover and EBITDA, and show DSCR sensitivity.',
    }),
    documents: [
      ...COMMON_DOCUMENTS,
      'GST returns for the last 12 months (turnover reconciliation)',
      'Existing loan/EMI schedule and credit bureau consent',
    ],
    notes: [
      'HDFC Bank may assess eligibility using GST/bank turnover and digital transaction history.',
      'Attach audited financials where turnover thresholds require them.',
    ],
    disclaimer: DPR_DISCLAIMER,
  },
];

function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function listBankDprTemplates(): BankDprTemplate[] {
  return BANK_DPR_TEMPLATES.map((template) => ({
    ...template,
    sections: template.sections.map((section) => ({ ...section })),
    documents: [...template.documents],
    notes: [...template.notes],
  }));
}

export function getBankDprTemplate(idOrBank?: unknown): BankDprTemplate {
  const raw = typeof idOrBank === 'string' ? idOrBank.trim() : '';
  if (!raw) {
    return BANK_DPR_TEMPLATES[0];
  }
  const key = slug(raw);
  const template = BANK_DPR_TEMPLATES.find(
    (item) =>
      item.id === key ||
      slug(item.bank) === key ||
      slug(item.shortName) === key ||
      item.bank.toLowerCase() === raw.toLowerCase() ||
      item.shortName.toLowerCase() === raw.toLowerCase(),
  );
  if (!template) {
    throw new Error(`Unknown bank DPR template: ${raw}`);
  }
  return template;
}

export interface BankDprInput extends BusinessPlanInput {
  bank?: unknown;
  templateId?: unknown;
  loanAmountInr?: unknown;
  interestRatePct?: unknown;
  annualInterestRatePct?: unknown;
  tenureMonths?: unknown;
  moratoriumMonths?: unknown;
}

export interface BankDprSectionOutput extends BankDprSection {
  content: string;
}

export const BANK_DPR_DSCR_COMFORT_THRESHOLD = 1.5;
const BANK_DPR_LOAN_DISCLAIMER =
  'Planning estimate only; actual EMI, moratorium, interest reset and DSCR must follow the lender sanction letter and CMA format.';

export interface BankDprRepaymentYear {
  year: number;
  openingBalanceInr: number;
  principalInr: number;
  interestInr: number;
  debtServiceInr: number;
  closingBalanceInr: number;
  ebitdaInr: number;
  dscr: number | null;
  dscrComfortable: boolean;
}

export interface BankDprLoanEstimate {
  currency: 'INR';
  loanAmountInr: number;
  annualInterestRatePct: number;
  tenureMonths: number;
  moratoriumMonths: number;
  repaymentMonths: number;
  monthlyEmiInr: number;
  moratoriumMonthlyInterestInr: number;
  totalInterestInr: number;
  totalRepaymentInr: number;
  yearly: BankDprRepaymentYear[];
  averageDscr: number | null;
  minimumDscr: number | null;
  minimumDscrYear: number | null;
  dscrComfortable: boolean | null;
  assumptions: string[];
  disclaimer: string;
}

export interface BankLoanInput {
  loanAmountInr?: unknown;
  interestRatePct?: unknown;
  annualInterestRatePct?: unknown;
  tenureMonths?: unknown;
  moratoriumMonths?: unknown;
}

function optionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Deterministic reducing-balance loan estimate with an interest-only moratorium
 * followed by level EMIs, and year-wise DSCR against projected EBITDA.
 */
export function estimateBankDprLoan(
  params: {
    financials: Pick<FinancialResult, 'projections' | 'fundingAsk'>;
  } & BankLoanInput,
): BankDprLoanEstimate {
  const financials = params.financials;
  const assumptions: string[] = [];
  const providedLoan = optionalNumber(params.loanAmountInr);
  const loanAmountInr = Math.max(
    0,
    Math.round(providedLoan != null ? providedLoan : (financials.fundingAsk?.amountInr ?? 0)),
  );
  assumptions.push(
    providedLoan != null
      ? `Loan amount provided: ${formatInr(loanAmountInr)}.`
      : `Loan amount defaults to the funding ask: ${formatInr(loanAmountInr)}.`,
  );

  const providedRate = optionalNumber(params.annualInterestRatePct ?? params.interestRatePct);
  const annualInterestRatePct =
    providedRate != null ? Math.min(50, Math.max(0, providedRate)) : 11.5;
  assumptions.push(
    providedRate != null
      ? `Interest rate provided: ${roundTo2(annualInterestRatePct)}% p.a. (reducing balance).`
      : 'Interest rate assumed at 11.5% p.a. (reducing balance; verify the current lender rate).',
  );

  const providedTenure = optionalNumber(params.tenureMonths);
  const tenureMonths = Math.max(
    1,
    Math.min(360, Math.round(providedTenure != null ? providedTenure : 60)),
  );
  assumptions.push(
    providedTenure != null
      ? `Tenure provided: ${tenureMonths} months.`
      : 'Tenure assumed at 60 months.',
  );

  const providedMoratorium = optionalNumber(params.moratoriumMonths);
  const requestedMoratorium =
    providedMoratorium != null ? Math.max(0, Math.round(providedMoratorium)) : 6;
  const moratoriumMonths = Math.min(Math.max(0, tenureMonths - 1), requestedMoratorium);
  assumptions.push(
    providedMoratorium != null
      ? `Moratorium provided: ${moratoriumMonths} months (interest serviced monthly, principal deferred).`
      : 'Moratorium assumed at 6 months (interest serviced monthly, principal deferred).',
  );
  assumptions.push(
    `DSCR = projected EBITDA / (interest + principal due) per year; comfort threshold assumed at ${BANK_DPR_DSCR_COMFORT_THRESHOLD.toFixed(2)}x.`,
  );

  const repaymentMonths = Math.max(1, tenureMonths - moratoriumMonths);
  const monthlyRate = annualInterestRatePct / 1200;
  let monthlyEmi = 0;
  if (loanAmountInr > 0) {
    if (monthlyRate === 0) {
      monthlyEmi = loanAmountInr / repaymentMonths;
    } else {
      const factor = Math.pow(1 + monthlyRate, repaymentMonths);
      monthlyEmi = (loanAmountInr * monthlyRate * factor) / (factor - 1);
    }
  }
  const moratoriumMonthlyInterest = loanAmountInr * monthlyRate;

  const yearlyRaw = new Map<
    number,
    { opening: number; principal: number; interest: number; closing: number }
  >();
  let balance = loanAmountInr;
  for (let month = 1; month <= tenureMonths; month += 1) {
    const year = Math.ceil(month / 12);
    const entry = yearlyRaw.get(year) ?? {
      opening: balance,
      principal: 0,
      interest: 0,
      closing: balance,
    };
    const interest = balance * monthlyRate;
    let principal = 0;
    if (loanAmountInr > 0 && month > moratoriumMonths) {
      principal = month === tenureMonths ? balance : Math.max(0, monthlyEmi - interest);
    }
    const actualPrincipal = Math.min(balance, principal);
    balance = Math.max(0, balance - actualPrincipal);
    entry.principal += actualPrincipal;
    entry.interest += interest;
    entry.closing = balance;
    yearlyRaw.set(year, entry);
  }

  let totalInterest = 0;
  for (const entry of yearlyRaw.values()) {
    totalInterest += entry.interest;
  }

  const yearly: BankDprRepaymentYear[] = financials.projections.map((projection) => {
    const raw = yearlyRaw.get(projection.year) ?? {
      opening: 0,
      principal: 0,
      interest: 0,
      closing: 0,
    };
    const principalInr = Math.round(raw.principal);
    const interestInr = Math.round(raw.interest);
    const debtServiceInr = principalInr + interestInr;
    const dscr = debtServiceInr > 0 ? roundTo2(projection.ebitdaInr / debtServiceInr) : null;
    return {
      year: projection.year,
      openingBalanceInr: Math.round(raw.opening),
      principalInr,
      interestInr,
      debtServiceInr,
      closingBalanceInr: Math.round(raw.closing),
      ebitdaInr: projection.ebitdaInr,
      dscr,
      dscrComfortable: dscr != null && dscr >= BANK_DPR_DSCR_COMFORT_THRESHOLD,
    };
  });

  const totalDebtService = yearly.reduce((sum, item) => sum + item.debtServiceInr, 0);
  const totalEbitda = yearly.reduce((sum, item) => sum + item.ebitdaInr, 0);
  const dscrYears = yearly.filter((item) => item.dscr != null);
  const minimumYear =
    dscrYears.length > 0
      ? dscrYears.reduce((min, item) =>
          (item.dscr ?? Infinity) < (min.dscr ?? Infinity) ? item : min,
        )
      : null;
  const averageDscr = totalDebtService > 0 ? roundTo2(totalEbitda / totalDebtService) : null;
  const minimumDscr = minimumYear?.dscr ?? null;

  return {
    currency: 'INR',
    loanAmountInr,
    annualInterestRatePct: roundTo2(annualInterestRatePct),
    tenureMonths,
    moratoriumMonths,
    repaymentMonths,
    monthlyEmiInr: Math.round(monthlyEmi),
    moratoriumMonthlyInterestInr: Math.round(moratoriumMonthlyInterest),
    totalInterestInr: Math.round(totalInterest),
    totalRepaymentInr: Math.round(loanAmountInr + totalInterest),
    yearly,
    averageDscr,
    minimumDscr,
    minimumDscrYear: minimumYear?.year ?? null,
    dscrComfortable: minimumDscr != null ? minimumDscr >= BANK_DPR_DSCR_COMFORT_THRESHOLD : null,
    assumptions,
    disclaimer: BANK_DPR_LOAN_DISCLAIMER,
  };
}

export interface BankDprResult {
  templateId: string;
  bank: string;
  templateTitle: string;
  title: string;
  currency: 'INR';
  sections: BankDprSectionOutput[];
  checklist: string[];
  notes: string[];
  financialSummary: {
    year1RevenueInr: number | null;
    fundingAskInr: number | null;
    breakEvenUnitsPerMonth: number | null;
    dscrNote: string;
    loanAmountInr: number | null;
    annualInterestRatePct: number | null;
    tenureMonths: number | null;
    moratoriumMonths: number | null;
    monthlyEmiInr: number | null;
    year1DebtServiceInr: number | null;
    year1Dscr: number | null;
    averageDscr: number | null;
    minimumDscr: number | null;
    totalInterestInr: number | null;
  };
  loanEstimate: BankDprLoanEstimate | null;
  businessPlan: BusinessPlanResult;
  disclaimer: string;
}

function planContent(plan: BusinessPlanResult, ...ids: string[]): string {
  return ids
    .map((id) => plan.sections.find((section) => section.id === id)?.content ?? '')
    .filter(Boolean)
    .join('\n\n');
}

function dscrTable(estimate: BankDprLoanEstimate): string {
  return estimate.yearly
    .map(
      (year) =>
        `- Year ${year.year}: EBITDA ${formatInr(year.ebitdaInr)}, interest ${formatInr(year.interestInr)}, principal ${formatInr(year.principalInr)}, debt service ${formatInr(year.debtServiceInr)}, DSCR ${year.dscr != null ? year.dscr.toFixed(2) : 'n/a'}`,
    )
    .join('\n');
}

function sectionContent(
  template: BankDprTemplate,
  section: BankDprSection,
  plan: BusinessPlanResult,
  financials: FinancialResult | null,
  loanEstimate: BankDprLoanEstimate | null,
): string {
  switch (section.id) {
    case 'executive_summary':
      return planContent(plan, 'executive_summary');
    case 'promoter_profile':
      return `${planContent(plan, 'team')}\n\nBank focus: ${template.focus}`;
    case 'project_description':
      return planContent(plan, 'solution', 'product');
    case 'market_and_competition':
      return planContent(plan, 'market', 'marketing');
    case 'technical_operations':
      return planContent(plan, 'operations');
    case 'financial_projections':
      return [
        planContent(plan, 'financials'),
        loanEstimate && loanEstimate.yearly.some((year) => year.dscr != null)
          ? `Estimated DSCR (planning):\n${dscrTable(loanEstimate)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    case 'dscr_statement':
      if (!loanEstimate || !loanEstimate.yearly.some((year) => year.dscr != null)) {
        return `${section.guidance}\n\nDSCR is not estimated because financials or a loan amount are unavailable. Provide financials and loan terms to generate the repayment estimate.`;
      }
      return [
        section.guidance,
        `Estimated repayment & DSCR (planning):\n${dscrTable(loanEstimate)}`,
        `Average DSCR: ${loanEstimate.averageDscr != null ? loanEstimate.averageDscr.toFixed(2) : 'n/a'}; minimum DSCR: ${loanEstimate.minimumDscr != null ? loanEstimate.minimumDscr.toFixed(2) : 'n/a'}${loanEstimate.minimumDscrYear != null ? ` in Year ${loanEstimate.minimumDscrYear}` : ''}. Comfort threshold used: ${BANK_DPR_DSCR_COMFORT_THRESHOLD.toFixed(2)}x.`,
        `Loan terms assumed: ${formatInr(loanEstimate.loanAmountInr)} at ${loanEstimate.annualInterestRatePct}% p.a. for ${loanEstimate.tenureMonths} months (${loanEstimate.moratoriumMonths}-month interest-only moratorium, ${loanEstimate.repaymentMonths} EMIs).`,
      ].join('\n\n');
    case 'loan_requirement_repayment':
      return [
        planContent(plan, 'funding_ask'),
        financials
          ? `Funding ask: ${financials.fundingAsk.formatted}. Estimated runway: ${financials.fundingAsk.runwayMonths ?? 'not computed'} months.`
          : 'Financials are excluded from this draft; enable them for the loan ask and repayment note.',
        loanEstimate && loanEstimate.loanAmountInr > 0
          ? [
              `Estimated loan: ${formatInr(loanEstimate.loanAmountInr)} at ${loanEstimate.annualInterestRatePct}% p.a. (reducing balance).`,
              `Tenure: ${loanEstimate.tenureMonths} months with a ${loanEstimate.moratoriumMonths}-month interest-only moratorium; ${loanEstimate.repaymentMonths} monthly EMIs of ${formatInr(loanEstimate.monthlyEmiInr)} after moratorium.`,
              `Moratorium monthly interest: ${formatInr(loanEstimate.moratoriumMonthlyInterestInr)}. Total interest over tenure: ${formatInr(loanEstimate.totalInterestInr)}; total repayment: ${formatInr(loanEstimate.totalRepaymentInr)}.`,
              `Year-wise estimate:\n${dscrTable(loanEstimate)}`,
              'Verify the sanctioned moratorium, EMI/NMI and interest reset with the lender before submission.',
            ].join('\n')
          : 'Repayment schedule: to be finalised with the lender based on sanctioned moratorium and EMI/NMI.',
      ].join('\n\n');
    case 'security_and_guarantee':
      return `${section.guidance}\n\nIndicative funding ask: ${
        financials ? financials.fundingAsk.formatted : 'not computed'
      }. Security and guarantee cover must be confirmed by the lender.`;
    case 'risk_analysis':
      return planContent(plan, 'risks');
    case 'annexures':
      return `Document checklist:\n${template.documents.map((item) => `- ${item}`).join('\n')}`;
    default:
      return section.guidance;
  }
}

export function generateBankDpr(input: BankDprInput): BankDprResult {
  const template = getBankDprTemplate(input?.templateId ?? input?.bank);
  const plan = generateBusinessPlan({
    ...input,
    includeFinancials: input?.includeFinancials !== false,
  });
  const financials = plan.financials;
  const loanEstimate = financials
    ? estimateBankDprLoan({
        financials,
        loanAmountInr: input?.loanAmountInr,
        interestRatePct: input?.interestRatePct,
        annualInterestRatePct: input?.annualInterestRatePct,
        tenureMonths: input?.tenureMonths,
        moratoriumMonths: input?.moratoriumMonths,
      })
    : null;
  const sections: BankDprSectionOutput[] = template.sections.map((section) => ({
    ...section,
    content: sectionContent(template, section, plan, financials, loanEstimate).trim(),
  }));
  const year1 = loanEstimate?.yearly.find((year) => year.year === 1) ?? null;
  const hasDscr =
    loanEstimate != null && loanEstimate.minimumDscr != null && loanEstimate.loanAmountInr > 0;
  return {
    templateId: template.id,
    bank: template.bank,
    templateTitle: template.title,
    title: `${plan.title} - ${template.shortName} DPR`,
    currency: 'INR',
    sections,
    checklist: [...template.documents],
    notes: [...template.notes],
    financialSummary: {
      year1RevenueInr: financials ? (financials.projections[0]?.revenueInr ?? null) : null,
      fundingAskInr: financials ? financials.fundingAsk.amountInr : null,
      breakEvenUnitsPerMonth: financials ? financials.breakEven.breakEvenUnitsPerMonth : null,
      dscrNote: hasDscr
        ? `Estimated DSCR (planning): Year 1 ${year1?.dscr != null ? year1.dscr.toFixed(2) : 'n/a'}, average ${loanEstimate.averageDscr?.toFixed(2) ?? 'n/a'}, minimum ${loanEstimate.minimumDscr?.toFixed(2)} in Year ${loanEstimate.minimumDscrYear}. Verify EMI/moratorium and DSCR in the lender CMA format.`
        : 'DSCR not estimated because financials or a loan amount are unavailable; compute from the proposed EMI schedule and projected cash flows in the lender CMA format.',
      loanAmountInr: loanEstimate ? loanEstimate.loanAmountInr : null,
      annualInterestRatePct: loanEstimate ? loanEstimate.annualInterestRatePct : null,
      tenureMonths: loanEstimate ? loanEstimate.tenureMonths : null,
      moratoriumMonths: loanEstimate ? loanEstimate.moratoriumMonths : null,
      monthlyEmiInr: loanEstimate ? loanEstimate.monthlyEmiInr : null,
      year1DebtServiceInr: year1 ? year1.debtServiceInr : null,
      year1Dscr: year1 ? year1.dscr : null,
      averageDscr: loanEstimate ? loanEstimate.averageDscr : null,
      minimumDscr: loanEstimate ? loanEstimate.minimumDscr : null,
      totalInterestInr: loanEstimate ? loanEstimate.totalInterestInr : null,
    },
    loanEstimate,
    businessPlan: plan,
    disclaimer: template.disclaimer,
  };
}

/* ------------------------------------------------------------------ */
/* E7: Financial model CSV / JSON export                                */
/* ------------------------------------------------------------------ */

const FINANCIAL_CSV_HEADERS = [
  'year',
  'units',
  'revenue_inr',
  'variable_costs_inr',
  'gross_profit_inr',
  'marketing_inr',
  'fixed_costs_inr',
  'ebitda_inr',
  'margin_pct',
  'principal_inr',
  'interest_inr',
  'debt_service_inr',
  'dscr',
] as const;

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function financialModelToCsv(
  financials: FinancialResult,
  loanEstimate?: BankDprLoanEstimate,
): string {
  const estimate = loanEstimate ?? estimateBankDprLoan({ financials });
  const rows = financials.projections.map((year) => {
    const loanYear = estimate.yearly.find((item) => item.year === year.year);
    return [
      year.year,
      year.units,
      year.revenueInr,
      year.variableCostsInr,
      year.grossProfitInr,
      year.marketingInr,
      year.fixedCostsInr,
      year.ebitdaInr,
      year.marginPct,
      loanYear?.principalInr ?? 0,
      loanYear?.interestInr ?? 0,
      loanYear?.debtServiceInr ?? 0,
      loanYear?.dscr != null ? loanYear.dscr.toFixed(2) : '',
    ]
      .map(csvCell)
      .join(',');
  });
  return [FINANCIAL_CSV_HEADERS.join(','), ...rows].join('\n');
}

export function financialModelToJson(
  financials: FinancialResult,
  loanEstimate?: BankDprLoanEstimate,
): string {
  const estimate = loanEstimate ?? estimateBankDprLoan({ financials });
  return JSON.stringify({ ...financials, loanEstimate: estimate }, null, 2);
}

export interface FinancialModelExport {
  format: 'csv' | 'json';
  content: string;
  rowCount: number;
}

export function exportFinancialModel(input: {
  financials: FinancialResult;
  format?: unknown;
  loanEstimate?: BankDprLoanEstimate;
  loan?: BankLoanInput;
}): FinancialModelExport {
  const financials = input?.financials;
  if (!financials || !Array.isArray(financials.projections)) {
    throw new Error('financials with projections is required');
  }
  const rawFormat = typeof input.format === 'string' ? input.format.trim().toLowerCase() : '';
  const format = rawFormat || 'json';
  if (format !== 'csv' && format !== 'json') {
    throw new Error("format must be 'csv' or 'json'");
  }
  const loanEstimate =
    input.loanEstimate ??
    estimateBankDprLoan({
      financials,
      loanAmountInr: input.loan?.loanAmountInr,
      interestRatePct: input.loan?.interestRatePct,
      annualInterestRatePct: input.loan?.annualInterestRatePct,
      tenureMonths: input.loan?.tenureMonths,
      moratoriumMonths: input.loan?.moratoriumMonths,
    });
  return {
    format,
    content:
      format === 'csv'
        ? financialModelToCsv(financials, loanEstimate)
        : financialModelToJson(financials, loanEstimate),
    rowCount: financials.projections.length,
  };
}

export function exportFinancialModelFromInput(
  input: FinancialInput & BankLoanInput & { format?: unknown },
): FinancialModelExport {
  const financials = computeFinancials(input);
  const loanEstimate = estimateBankDprLoan({
    financials,
    loanAmountInr: input?.loanAmountInr,
    interestRatePct: input?.interestRatePct,
    annualInterestRatePct: input?.annualInterestRatePct,
    tenureMonths: input?.tenureMonths,
    moratoriumMonths: input?.moratoriumMonths,
  });
  return exportFinancialModel({ financials, loanEstimate, format: input?.format });
}
