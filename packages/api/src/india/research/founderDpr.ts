import {
  computeFinancials,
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
}

export interface BankDprSectionOutput extends BankDprSection {
  content: string;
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
  };
  businessPlan: BusinessPlanResult;
  disclaimer: string;
}

function planContent(plan: BusinessPlanResult, ...ids: string[]): string {
  return ids
    .map((id) => plan.sections.find((section) => section.id === id)?.content ?? '')
    .filter(Boolean)
    .join('\n\n');
}

function sectionContent(
  template: BankDprTemplate,
  section: BankDprSection,
  plan: BusinessPlanResult,
  financials: FinancialResult | null,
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
      return planContent(plan, 'financials');
    case 'loan_requirement_repayment':
      return [
        planContent(plan, 'funding_ask'),
        financials
          ? `Funding ask: ${financials.fundingAsk.formatted}. Estimated runway: ${financials.fundingAsk.runwayMonths ?? 'not computed'} months.`
          : 'Financials are excluded from this draft; enable them for the loan ask and repayment note.',
        'Repayment schedule: to be finalised with the lender based on sanctioned moratorium and EMI/NMI.',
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
  const sections: BankDprSectionOutput[] = template.sections.map((section) => ({
    ...section,
    content: sectionContent(template, section, plan, financials).trim(),
  }));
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
      dscrNote:
        'DSCR must be computed from the proposed EMI schedule and projected cash flows in the lender CMA format; not estimated here.',
    },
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
] as const;

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function financialModelToCsv(financials: FinancialResult): string {
  const rows = financials.projections.map((year) =>
    [
      year.year,
      year.units,
      year.revenueInr,
      year.variableCostsInr,
      year.grossProfitInr,
      year.marketingInr,
      year.fixedCostsInr,
      year.ebitdaInr,
      year.marginPct,
    ]
      .map(csvCell)
      .join(','),
  );
  return [FINANCIAL_CSV_HEADERS.join(','), ...rows].join('\n');
}

export function financialModelToJson(financials: FinancialResult): string {
  return JSON.stringify(financials, null, 2);
}

export interface FinancialModelExport {
  format: 'csv' | 'json';
  content: string;
  rowCount: number;
}

export function exportFinancialModel(input: {
  financials: FinancialResult;
  format?: unknown;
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
  return {
    format,
    content: format === 'csv' ? financialModelToCsv(financials) : financialModelToJson(financials),
    rowCount: financials.projections.length,
  };
}

export function exportFinancialModelFromInput(
  input: FinancialInput & { format?: unknown },
): FinancialModelExport {
  return exportFinancialModel({ financials: computeFinancials(input), format: input?.format });
}
