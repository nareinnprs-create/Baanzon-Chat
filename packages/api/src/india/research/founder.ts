/**
 * F1: Idea-to-Business Validator.
 * F2: Business Plan + DPR + Loan/Scheme Matcher.
 * Pure deterministic logic with explicit assumptions and explainable scoring.
 */

export type SectorKey =
  | 'fintech'
  | 'edtech'
  | 'healthtech'
  | 'agritech'
  | 'ecommerce'
  | 'foodtech'
  | 'saas'
  | 'logistics'
  | 'cleantech'
  | 'services'
  | 'manufacturing'
  | 'general';

interface SectorProfile {
  label: string;
  keywords: string[];
  tamInr: number;
  priceBandInr: [number, number, number];
  monthlyUnitsYear1: number;
  fixedCostsMonthlyInr: number;
  regulatoryRisk: string;
  regulatoryMitigation: string;
}

const CRORE = 1e7;
const LAKH = 1e5;

const SECTOR_PROFILES: Record<SectorKey, SectorProfile> = {
  fintech: {
    label: 'FinTech',
    keywords: [
      'fintech',
      'payment',
      'upi',
      'lending',
      'loan',
      'credit',
      'insurance',
      'banking',
      'wallet',
      'invest',
      'wealth',
      'accounting',
      'invoice',
      'gst',
    ],
    tamInr: 120000 * CRORE,
    priceBandInr: [49, 299, 1499],
    monthlyUnitsYear1: 500,
    fixedCostsMonthlyInr: 150000,
    regulatoryRisk: 'RBI licensing, KYC/AML and payment-aggregator rules can delay launch.',
    regulatoryMitigation:
      'Take regulatory counsel early; partner with a licensed bank/PA instead of handling funds directly.',
  },
  edtech: {
    label: 'EdTech',
    keywords: [
      'education',
      'learning',
      'tutor',
      'exam',
      'course',
      'school',
      'college',
      'upskilling',
      'coaching',
    ],
    tamInr: 4500 * CRORE,
    priceBandInr: [499, 1999, 7999],
    monthlyUnitsYear1: 150,
    fixedCostsMonthlyInr: 80000,
    regulatoryRisk: 'Advertising claims, refund norms and child-data consent (DPDP Act) need care.',
    regulatoryMitigation:
      'Publish clear refund policy, avoid outcome guarantees, and obtain parental consent for minors.',
  },
  healthtech: {
    label: 'HealthTech',
    keywords: [
      'health',
      'clinic',
      'doctor',
      'patient',
      'medical',
      'telemedicine',
      'pharma',
      'diagnostic',
      'wellness',
      'fitness',
      'mental',
    ],
    tamInr: 15000 * CRORE,
    priceBandInr: [299, 999, 4999],
    monthlyUnitsYear1: 120,
    fixedCostsMonthlyInr: 120000,
    regulatoryRisk:
      'Telemedicine guidelines, clinical claims and patient-data handling under DPDP Act.',
    regulatoryMitigation:
      'Use registered practitioners, follow Telemedicine Practice Guidelines, and encrypt patient data.',
  },
  agritech: {
    label: 'AgriTech',
    keywords: [
      'farm',
      'agriculture',
      'crop',
      'farmer',
      'kisan',
      'dairy',
      'harvest',
      'soil',
      'irrigation',
      'mandi',
    ],
    tamInr: 65000 * CRORE,
    priceBandInr: [199, 999, 4999],
    monthlyUnitsYear1: 200,
    fixedCostsMonthlyInr: 60000,
    regulatoryRisk: 'APMC/eNAM rules, input licensing and seasonal cash-flow cycles.',
    regulatoryMitigation:
      'Pilot with FPOs, verify state mandi rules, and plan working capital for harvest cycles.',
  },
  ecommerce: {
    label: 'E-commerce / D2C',
    keywords: [
      'ecommerce',
      'e-commerce',
      'marketplace',
      'store',
      'retail',
      'd2c',
      'shop',
      'product',
      'fashion',
      'grocery',
    ],
    tamInr: 120000 * CRORE,
    priceBandInr: [299, 999, 2999],
    monthlyUnitsYear1: 300,
    fixedCostsMonthlyInr: 100000,
    regulatoryRisk:
      'GST registration, legal metrology labelling and Consumer Protection (e-commerce) rules.',
    regulatoryMitigation:
      'Register for GST, publish seller/return policies, and verify product labelling before listing.',
  },
  foodtech: {
    label: 'FoodTech',
    keywords: [
      'food',
      'restaurant',
      'kitchen',
      'tiffin',
      'catering',
      'delivery',
      'snack',
      'beverage',
      'cloud kitchen',
    ],
    tamInr: 9000 * CRORE,
    priceBandInr: [99, 249, 599],
    monthlyUnitsYear1: 800,
    fixedCostsMonthlyInr: 150000,
    regulatoryRisk: 'FSSAI licence, hygiene audits and aggregator commission pressure.',
    regulatoryMitigation:
      'Obtain FSSAI registration before launch and keep unit-level contribution margin positive after commissions.',
  },
  saas: {
    label: 'SaaS / Software',
    keywords: [
      'saas',
      'software',
      'crm',
      'erp',
      'dashboard',
      'automation',
      'api',
      'platform',
      'ai',
      'analytics',
      'cloud',
      'b2b',
    ],
    tamInr: 3000 * CRORE,
    priceBandInr: [499, 1999, 9999],
    monthlyUnitsYear1: 60,
    fixedCostsMonthlyInr: 100000,
    regulatoryRisk:
      'Data protection (DPDP Act), data localisation expectations and uptime commitments.',
    regulatoryMitigation:
      'Document consent, offer India-region hosting, and publish an SLA before enterprise sales.',
  },
  logistics: {
    label: 'Logistics',
    keywords: [
      'logistics',
      'delivery',
      'courier',
      'shipping',
      'warehouse',
      'transport',
      'fleet',
      'supply chain',
    ],
    tamInr: 25000 * CRORE,
    priceBandInr: [499, 1999, 9999],
    monthlyUnitsYear1: 200,
    fixedCostsMonthlyInr: 120000,
    regulatoryRisk: 'GST e-way bills, vehicle permits and fuel-price volatility.',
    regulatoryMitigation:
      'Build fuel surcharge clauses into contracts and automate e-way bill documentation.',
  },
  cleantech: {
    label: 'CleanTech',
    keywords: [
      'solar',
      'renewable',
      'ev',
      'electric vehicle',
      'waste',
      'recycling',
      'water',
      'energy',
      'sustainability',
    ],
    tamInr: 20000 * CRORE,
    priceBandInr: [999, 4999, 19999],
    monthlyUnitsYear1: 30,
    fixedCostsMonthlyInr: 150000,
    regulatoryRisk: 'DISCOM approvals, subsidy disbursement delays and equipment certification.',
    regulatoryMitigation:
      'Confirm state subsidy timelines and stage payments with hardware milestones.',
  },
  services: {
    label: 'Services',
    keywords: [
      'service',
      'salon',
      'repair',
      'cleaning',
      'home service',
      'booking',
      'consulting',
      'agency',
      'rental',
    ],
    tamInr: 30000 * CRORE,
    priceBandInr: [299, 999, 4999],
    monthlyUnitsYear1: 120,
    fixedCostsMonthlyInr: 50000,
    regulatoryRisk:
      'Local shop-and-establishment rules, labour compliance and trust/safety of field staff.',
    regulatoryMitigation:
      'Check state Shops & Establishments registration and run background verification for staff.',
  },
  manufacturing: {
    label: 'Manufacturing / MSME',
    keywords: [
      'manufacturing',
      'factory',
      'textile',
      'handicraft',
      'machine',
      'hardware',
      'msme',
      'production',
      'artisan',
    ],
    tamInr: 50000 * CRORE,
    priceBandInr: [999, 9999, 49999],
    monthlyUnitsYear1: 40,
    fixedCostsMonthlyInr: 200000,
    regulatoryRisk:
      'Factory licence, pollution consent, GST and BIS/quality certification where applicable.',
    regulatoryMitigation:
      'Map licences per product line and register on Udyam before applying for MSME credit.',
  },
  general: {
    label: 'General Business',
    keywords: [],
    tamInr: 40000 * CRORE,
    priceBandInr: [299, 999, 4999],
    monthlyUnitsYear1: 100,
    fixedCostsMonthlyInr: 75000,
    regulatoryRisk: 'Entity registration, GST threshold and sector-specific licences.',
    regulatoryMitigation: 'Confirm GST applicability and local licences before first sale.',
  },
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const text = asString(value)
    .toLowerCase()
    .replace(/[₹,\s]/g, '');
  if (!text) {
    return null;
  }
  const match = text.match(/^(-?\d+(?:\.\d+)?)(cr|crore|lakh|lac|l|k)?$/);
  if (!match) {
    return null;
  }
  const base = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(base)) {
    return null;
  }
  if (unit === 'cr' || unit === 'crore') {
    return base * CRORE;
  }
  if (unit === 'lakh' || unit === 'lac' || unit === 'l') {
    return base * LAKH;
  }
  if (unit === 'k') {
    return base * 1000;
  }
  return base;
}

function round(value: number, digits = 0): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function groupIndian(value: number): string {
  const num = Math.round(value);
  const sign = num < 0 ? '-' : '';
  const digits = String(Math.abs(num));
  if (digits.length <= 3) {
    return `${sign}${digits}`;
  }
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}${rest},${lastThree}`;
}

function formatIndianDecimal(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const [intPart, fracPart] = String(rounded).split('.');
  return `${groupIndian(Number(intPart))}${fracPart ? `.${fracPart}` : ''}`;
}

export function formatInr(value: number): string {
  const abs = Math.abs(value);
  if (abs >= CRORE) {
    return `₹${formatIndianDecimal(value / CRORE)} crore`;
  }
  if (abs >= LAKH) {
    return `₹${formatIndianDecimal(value / LAKH)} lakh`;
  }
  return `₹${groupIndian(value)}`;
}

const GENERIC_SECTOR_KEYWORDS = new Set([
  'upi',
  'payment',
  'payments',
  'gst',
  'platform',
  'marketplace',
  'store',
  'shop',
  'product',
  'retail',
  'service',
  'booking',
  'delivery',
  'app',
  'software',
  'ai',
  'cloud',
  'data',
  'api',
]);

export function detectSector(text: string): SectorKey {
  const lower = text.toLowerCase();
  let best: { key: SectorKey; score: number } = { key: 'general', score: 0 };
  for (const key of Object.keys(SECTOR_PROFILES) as SectorKey[]) {
    if (key === 'general') {
      continue;
    }
    const score = SECTOR_PROFILES[key].keywords.reduce((sum, keyword) => {
      if (!lower.includes(keyword.toLowerCase())) {
        return sum;
      }
      return sum + (GENERIC_SECTOR_KEYWORDS.has(keyword.toLowerCase()) ? 0.25 : 1);
    }, 0);
    if (score > best.score) {
      best = { key, score };
    }
  }
  return best.key;
}

/* ------------------------------------------------------------------ */
/* F1: Idea validator                                                   */
/* ------------------------------------------------------------------ */

export interface IdeaValidationInput {
  idea?: unknown;
  market?: unknown;
  currency?: unknown;
  team?: unknown;
  founder?: unknown;
}

export interface IdeaValidationResult {
  idea: string;
  sector: { key: SectorKey; label: string };
  currency: 'INR';
  marketSizing: {
    tamInr: number;
    samInr: number;
    somInr: number;
    formatted: { tam: string; sam: string; som: string };
    formula: string;
    assumptions: string[];
  };
  competitors: {
    categories: Array<{
      type: string;
      description: string;
      whatToCheck: string;
      exampleSearch: string;
    }>;
  };
  customerInterviewQuestions: string[];
  pricing: {
    model: string;
    suggestions: Array<{
      tier: string;
      priceInr: number;
      billingCycle: string;
      targetSegment: string;
      rationale: string;
    }>;
    recommendedPriceInr: number;
  };
  risks: Array<{
    category: string;
    risk: string;
    mitigation: string;
    severity: 'low' | 'medium' | 'high';
  }>;
  scorecard: {
    total: number;
    max: number;
    band: 'strong' | 'promising' | 'early';
    criteria: Array<{
      criterion: string;
      score: number;
      max: number;
      weight: number;
      rationale: string;
    }>;
  };
  recommendation: {
    verdict: 'GO' | 'CONDITIONAL_GO' | 'NO_GO';
    confidence: 'low' | 'medium' | 'high';
    reasons: string[];
    missingInfo: string[];
    nextSteps: string[];
  };
  disclaimer: string;
}

function ideaText(input: unknown): string {
  if (typeof input === 'string') {
    return input.trim();
  }
  const record = asRecord(input);
  const candidate =
    record.idea ?? record.text ?? record.description ?? record.summary ?? record.title ?? '';
  return asString(candidate);
}

function marketRecord(market: unknown): { record: Record<string, unknown>; text: string } {
  if (typeof market === 'string') {
    return { record: {}, text: market.trim() };
  }
  const record = asRecord(market);
  const text = [
    record.location,
    record.city,
    record.region,
    record.targetSegment,
    record.segment,
    record.notes,
  ]
    .map(asString)
    .filter(Boolean)
    .join(' ');
  return { record, text };
}

function scoreIdea(
  idea: string,
  market: Record<string, unknown>,
  marketText: string,
  sector: SectorKey,
  hasTeam: boolean,
): IdeaValidationResult['scorecard'] {
  const lower = idea.toLowerCase();
  const words = idea.split(/\s+/).filter(Boolean);
  const criteria: IdeaValidationResult['scorecard']['criteria'] = [];

  const problemHits = [
    /(problem|pain|struggle|manual|slow|expensive|costly|waste|delay|fraud|gap|lack|difficult|hard)/i,
    /(for|helps|helping|solves|enable|enables|lets|allows|who)/i,
  ].filter((pattern) => pattern.test(idea)).length;
  const problemScore = Math.min(
    10,
    3 + (words.length >= 12 ? 2 : 0) + problemHits * 2 + (words.length >= 25 ? 1 : 0),
  );
  criteria.push({
    criterion: 'problem_clarity',
    score: problemScore,
    max: 10,
    weight: 20,
    rationale:
      problemScore >= 7
        ? 'Idea describes a problem and audience clearly.'
        : 'Idea is brief; name the customer, the pain and the current workaround.',
  });

  const marketDetails = Object.keys(market).length > 0 || marketText.length > 0;
  const marketScore = Math.min(
    10,
    4 +
      (marketDetails ? 3 : 0) +
      (marketText.length > 20 ? 1 : 0) +
      (toNumber(market.tamInr ?? market.tam) != null ? 2 : 0),
  );
  criteria.push({
    criterion: 'market_size',
    score: marketScore,
    max: 10,
    weight: 15,
    rationale: marketDetails
      ? 'Market inputs were supplied and used for TAM/SAM/SOM.'
      : 'No market inputs supplied; sizing uses sector planning assumptions.',
  });

  const diffHits = [
    'ai',
    'unique',
    'first',
    'patent',
    'local',
    'regional',
    'vernacular',
    'bharat',
    'india',
    'offline',
    'whatsapp',
    'data',
    'network',
    'integrated',
    'affordable',
  ].filter((keyword) => lower.includes(keyword)).length;
  const diffScore = Math.min(10, 3 + diffHits * 1.5 + (words.length >= 20 ? 1 : 0));
  criteria.push({
    criterion: 'differentiation',
    score: round(diffScore, 1),
    max: 10,
    weight: 15,
    rationale:
      diffHits > 0
        ? `Differentiation signals found: ${diffHits} keyword(s) such as local/India/technology focus.`
        : 'No clear differentiation signal; state why customers will pick you over incumbents.',
  });

  const priceGiven = toNumber(market.averagePriceInr ?? market.priceInr ?? market.price) != null;
  const monetizationHits = [
    'price',
    'subscription',
    'commission',
    'fee',
    'freemium',
    'paid',
    'revenue',
    'margin',
    'per order',
    'per month',
    'saas',
  ].filter((keyword) => lower.includes(keyword)).length;
  const monetizationScore = Math.min(10, 4 + (priceGiven ? 3 : 0) + monetizationHits * 1.5);
  criteria.push({
    criterion: 'monetization',
    score: round(monetizationScore, 1),
    max: 10,
    weight: 15,
    rationale:
      priceGiven || monetizationHits > 0
        ? 'Pricing or revenue model signal present.'
        : 'Revenue model not stated; choose a pricing model and validate willingness to pay.',
  });

  const feasibilityScore = Math.min(
    10,
    5 + (words.length >= 15 ? 1 : 0) + (marketDetails ? 1 : 0) + (hasTeam ? 1 : 0),
  );
  criteria.push({
    criterion: 'feasibility',
    score: feasibilityScore,
    max: 10,
    weight: 10,
    rationale:
      feasibilityScore >= 7
        ? 'Scope is described enough to build an MVP.'
        : 'MVP scope and operating constraints need definition.',
  });

  const indiaKeywords = [
    'india',
    'bharat',
    'upi',
    'gst',
    'whatsapp',
    'hindi',
    'vernacular',
    'tier-2',
    'tier 2',
    'rural',
    'state',
    'panchayat',
    'kisan',
    'msme',
  ];
  const indiaHits = indiaKeywords.filter(
    (keyword) => lower.includes(keyword) || marketText.toLowerCase().includes(keyword),
  ).length;
  const indiaScore = Math.min(10, 3 + indiaHits * 2);
  criteria.push({
    criterion: 'india_readiness',
    score: indiaScore,
    max: 10,
    weight: 10,
    rationale:
      indiaHits > 0
        ? `India-specific context signals: ${indiaHits} keyword(s).`
        : 'No India-specific distribution, payment or language context stated.',
  });

  const teamScore = hasTeam ? 8 : 3;
  criteria.push({
    criterion: 'team',
    score: teamScore,
    max: 10,
    weight: 15,
    rationale: hasTeam
      ? 'Team/founder details supplied.'
      : 'Team details missing; add founder and key roles.',
  });

  const total = Math.round(
    criteria.reduce((sum, item) => sum + (item.score / item.max) * item.weight, 0),
  );
  const band = total >= 70 ? 'strong' : total >= 50 ? 'promising' : 'early';
  return { total, max: 100, band, criteria };
}

export function validateIdea(input: IdeaValidationInput): IdeaValidationResult {
  const idea = ideaText(input?.idea);
  const sectorKey = detectSector(idea);
  const profile = SECTOR_PROFILES[sectorKey];
  const { record: market, text: marketText } = marketRecord(input?.market);
  const hasTeam = Boolean(
    asString((input as Record<string, unknown>)?.team) ||
      asString((input as Record<string, unknown>)?.founder),
  );
  const assumptions: string[] = [];

  const currencyInput = asString(input?.currency).toUpperCase();
  if (currencyInput && currencyInput !== 'INR') {
    assumptions.push(
      `Currency input '${currencyInput}' ignored: India market sizing is reported in INR.`,
    );
  }

  const providedTam = toNumber(market.tamInr ?? market.tam);
  const providedSam = toNumber(market.samInr ?? market.sam);
  const providedSom = toNumber(market.somInr ?? market.som);
  const customerCount = toNumber(market.customerCount ?? market.customers);
  const averagePriceInr = toNumber(market.averagePriceInr ?? market.priceInr ?? market.price);

  let tamInr: number;
  if (providedTam != null && providedTam > 0) {
    tamInr = providedTam;
    assumptions.push(`TAM provided in input: ${formatInr(tamInr)}.`);
  } else if (
    customerCount != null &&
    customerCount > 0 &&
    averagePriceInr != null &&
    averagePriceInr > 0
  ) {
    tamInr = customerCount * averagePriceInr;
    assumptions.push(
      `TAM = customerCount (${groupIndian(customerCount)}) × averagePriceInr (${formatInr(averagePriceInr)}) = ${formatInr(tamInr)}.`,
    );
  } else {
    tamInr = profile.tamInr;
    assumptions.push(
      `TAM default for ${profile.label} in India is a planning estimate (${formatInr(tamInr)}); replace with primary research.`,
    );
  }

  let samRatio = 0.15;
  if (/\brural\b/i.test(marketText)) {
    samRatio = 0.08;
    assumptions.push('SAM uses 8% of TAM because the stated market is rural-focused.');
  } else {
    assumptions.push('SAM uses 15% of TAM as the digitally/serviceably reachable segment.');
  }
  const samInr = providedSam != null && providedSam > 0 ? providedSam : round(tamInr * samRatio);
  if (providedSam != null && providedSam > 0) {
    assumptions.push(`SAM provided in input: ${formatInr(samInr)}.`);
  }

  const somRatio = 0.02;
  const somInr = providedSom != null && providedSom > 0 ? providedSom : round(samInr * somRatio);
  if (providedSom != null && providedSom > 0) {
    assumptions.push(`SOM provided in input: ${formatInr(somInr)}.`);
  } else {
    assumptions.push('SOM assumes a realistic 2% share of SAM over the first 3 years.');
  }

  const competitorCategories = [
    {
      type: 'direct',
      description: `Startups and digital products solving the same problem in ${profile.label}.`,
      whatToCheck: 'Pricing, funding, traction, reviews and feature gaps.',
      exampleSearch: `${profile.label} startup India competitor ${idea.slice(0, 60)}`,
    },
    {
      type: 'adjacent',
      description: 'Larger platforms or apps that could bundle this feature.',
      whatToCheck: 'Bundling risk, distribution advantage and partnership options.',
      exampleSearch: `India ${profile.label} platform features pricing`,
    },
    {
      type: 'unorganized_local',
      description: 'Local shops, agents, consultants and offline providers.',
      whatToCheck: 'Why customers still use them (trust, cash, language, relationship).',
      exampleSearch: `local ${profile.label} provider near me India`,
    },
    {
      type: 'substitutes',
      description: 'Spreadsheets, WhatsApp groups, manual processes or doing nothing.',
      whatToCheck: 'Switching cost and the real pain of the status quo.',
      exampleSearch: `${profile.label} India manual process workaround`,
    },
    {
      type: 'government_cooperative',
      description: 'Government portals, PSU schemes and cooperatives/FPOs.',
      whatToCheck: 'Free alternatives, scheme overlap and possible partnership.',
      exampleSearch: `government ${profile.label} scheme India`,
    },
  ];

  const questions = [
    `Walk me through how you currently handle this ${profile.label.toLowerCase()} need today.`,
    'What is the hardest or most frustrating part of that process?',
    'How much time or money do you spend on it each month?',
    'What alternatives have you tried, and why did they fall short?',
    'What would make you switch to a new solution?',
    `What price would feel fair for this, and what would feel too expensive?`,
    'Who decides the purchase, and who actually uses it?',
    'What proof or trust signals do you need (GST invoice, UPI, local language, reviews)?',
    'How do you prefer to pay: UPI, cash, monthly subscription or EMI?',
    'Would you pay for this today, or introduce me to someone who would?',
  ];

  const lowerIdea = idea.toLowerCase();
  const pricingModel = /(subscription|saas|monthly|per month)/i.test(lowerIdea)
    ? 'monthly_subscription'
    : /(commission|marketplace|take rate)/i.test(lowerIdea)
      ? 'commission'
      : /(per order|per delivery|per ride|per kg)/i.test(lowerIdea)
        ? 'per_transaction'
        : 'tiered_hybrid';

  const [low, mid, high] = profile.priceBandInr;
  const standardPrice =
    averagePriceInr != null && averagePriceInr > 0 ? Math.round(averagePriceInr) : mid;
  const entryPrice =
    averagePriceInr != null && averagePriceInr > 0
      ? Math.max(1, Math.round(standardPrice * 0.4))
      : low;
  const premiumPrice =
    averagePriceInr != null && averagePriceInr > 0 ? Math.round(standardPrice * 2) : high;
  const billingCycle =
    pricingModel === 'monthly_subscription'
      ? 'per month'
      : pricingModel === 'commission'
        ? 'percentage of transaction'
        : pricingModel === 'per_transaction'
          ? 'per order'
          : 'one-time or monthly';
  const pricingSuggestions = [
    {
      tier: 'entry',
      priceInr: entryPrice,
      billingCycle,
      targetSegment: 'Price-sensitive first-time users / students / small shops',
      rationale: 'Low-friction entry to drive adoption and referrals.',
    },
    {
      tier: 'standard',
      priceInr: standardPrice,
      billingCycle,
      targetSegment: 'Core target customer segment',
      rationale:
        averagePriceInr != null
          ? 'Based on the average price supplied in market input.'
          : `Mid-point of the ${profile.label} planning price band.`,
    },
    {
      tier: 'premium',
      priceInr: premiumPrice,
      billingCycle,
      targetSegment: 'Power users / businesses needing more features or support',
      rationale: 'Higher willingness-to-pay tier for advanced features or SLAs.',
    },
  ];

  const risks: IdeaValidationResult['risks'] = [
    {
      category: 'market',
      risk: 'Demand assumptions may be optimistic without paid customer validation.',
      mitigation:
        'Run 15-20 customer interviews and a small paid pilot before building the full product.',
      severity: 'high',
    },
    {
      category: 'competition',
      risk: 'Incumbents or local substitutes may match the offering quickly.',
      mitigation: 'Pick a narrow wedge segment and build distribution or data advantages.',
      severity: 'medium',
    },
    {
      category: 'financial',
      risk: 'Unit economics may stay negative if acquisition cost exceeds contribution margin.',
      mitigation:
        'Track contribution margin per order/customer and cap marketing spend until payback is proven.',
      severity: 'medium',
    },
    {
      category: 'regulatory',
      risk: profile.regulatoryRisk,
      mitigation: profile.regulatoryMitigation,
      severity: sectorKey === 'fintech' || sectorKey === 'healthtech' ? 'high' : 'medium',
    },
    {
      category: 'india_ops',
      risk: 'Fragmented language, payments and offline distribution can raise operating cost.',
      mitigation:
        'Start in one city/state, support UPI and local language, and document repeatable playbooks.',
      severity: 'medium',
    },
    {
      category: 'execution',
      risk: 'Team capacity or missing domain expertise can slow delivery.',
      mitigation: 'Define an MVP with one measurable outcome and assign clear owners.',
      severity: 'medium',
    },
  ];

  const scorecard = scoreIdea(idea, market, marketText, sectorKey, hasTeam);
  const missingInfo: string[] = [];
  if (!idea) {
    missingInfo.push('idea');
  }
  if (Object.keys(market).length === 0 && !marketText) {
    missingInfo.push(
      'market details (location, target segment, TAM/SAM/SOM or customer count and price)',
    );
  }
  if (averagePriceInr == null && !/(price|subscription|commission|fee)/i.test(lowerIdea)) {
    missingInfo.push('pricing or revenue model');
  }
  if (!hasTeam) {
    missingInfo.push('team/founder details');
  }
  if (!/(india|bharat|upi|gst|whatsapp|hindi|vernacular|tier-2|tier 2|rural|state)/i.test(idea)) {
    missingInfo.push('India-specific distribution and payment context');
  }

  const verdict: IdeaValidationResult['recommendation']['verdict'] =
    scorecard.total >= 65 ? 'GO' : scorecard.total >= 40 ? 'CONDITIONAL_GO' : 'NO_GO';
  const confidence: IdeaValidationResult['recommendation']['confidence'] =
    missingInfo.length <= 1 && idea.split(/\s+/).length >= 15
      ? 'high'
      : missingInfo.length <= 2
        ? 'medium'
        : 'low';

  const strengths = scorecard.criteria
    .filter((item) => item.score / item.max >= 0.7)
    .map((item) => item.criterion);
  const gaps = scorecard.criteria
    .filter((item) => item.score / item.max < 0.5)
    .map((item) => item.criterion);

  const reasons: string[] = [];
  if (idea) {
    reasons.push(`Detected sector: ${profile.label}.`);
  }
  if (strengths.length > 0) {
    reasons.push(`Strong areas: ${strengths.join(', ')}.`);
  }
  if (gaps.length > 0) {
    reasons.push(`Weak areas: ${gaps.join(', ')}.`);
  }
  reasons.push(`Weighted score ${scorecard.total}/100 (${scorecard.band}).`);

  const nextSteps = [
    'Validate the problem with 15-20 customer interviews.',
    'Run a landing-page or WhatsApp/UPI pre-order test to confirm willingness to pay.',
    'Confirm regulatory and licensing requirements for the chosen sector and state.',
    'Prepare a one-page unit-economics sheet and 90-day MVP plan.',
    'Apply for Udyam registration and check eligible Startup India/MSME schemes.',
  ];

  return {
    idea,
    sector: { key: sectorKey, label: profile.label },
    currency: 'INR',
    marketSizing: {
      tamInr,
      samInr,
      somInr,
      formatted: {
        tam: formatInr(tamInr),
        sam: formatInr(samInr),
        som: formatInr(somInr),
      },
      formula:
        'TAM = total market spend; SAM = TAM × reachable share; SOM = SAM × obtainable share (3 years).',
      assumptions,
    },
    competitors: { categories: competitorCategories },
    customerInterviewQuestions: questions,
    pricing: {
      model: pricingModel,
      suggestions: pricingSuggestions,
      recommendedPriceInr: standardPrice,
    },
    risks,
    scorecard,
    recommendation: {
      verdict,
      confidence,
      reasons,
      missingInfo,
      nextSteps,
    },
    disclaimer:
      'Deterministic planning estimate based on the inputs supplied and stated assumptions. Not investment, legal or tax advice; validate market size and eligibility with primary research and official scheme guidelines.',
  };
}

/* ------------------------------------------------------------------ */
/* F2: Business plan + DPR + financials                                 */
/* ------------------------------------------------------------------ */

export interface FinancialInput {
  idea?: unknown;
  sector?: unknown;
  priceInr?: unknown;
  monthlyUnitsYear1?: unknown;
  unitsYear1?: unknown;
  growthRate?: unknown;
  variableCostPerUnit?: unknown;
  fixedCostsMonthly?: unknown;
  marketingPctOfRevenue?: unknown;
  cacInr?: unknown;
  fundingAskInr?: unknown;
}

export interface FinancialResult {
  currency: 'INR';
  assumptions: string[];
  unitEconomics: {
    priceInr: number;
    variableCostPerUnitInr: number;
    contributionMarginInr: number;
    contributionMarginPct: number;
    cacInr: number;
    ltvInr: number;
    ltvToCac: number;
    paybackMonths: number | null;
  };
  projections: Array<{
    year: number;
    units: number;
    revenueInr: number;
    variableCostsInr: number;
    grossProfitInr: number;
    marketingInr: number;
    fixedCostsInr: number;
    ebitdaInr: number;
    marginPct: number;
  }>;
  breakEven: {
    monthlyFixedCostsInr: number;
    breakEvenUnitsPerMonth: number;
    breakEvenRevenueInr: number;
  };
  fundingAsk: {
    amountInr: number;
    formatted: string;
    useOfFunds: Array<{ category: string; pct: number; amountInr: number }>;
    runwayMonths: number | null;
  };
}

function resolveSector(idea: string, explicit?: unknown): SectorKey {
  const key = asString(explicit).toLowerCase() as SectorKey;
  if (key && key in SECTOR_PROFILES) {
    return key;
  }
  return detectSector(idea);
}

export function computeFinancials(input: FinancialInput): FinancialResult {
  const idea = ideaText(input?.idea);
  const sectorKey = resolveSector(idea, input?.sector);
  const profile = SECTOR_PROFILES[sectorKey];
  const assumptions: string[] = [];

  const providedPrice = toNumber(input?.priceInr);
  const priceInr =
    providedPrice != null && providedPrice > 0 ? providedPrice : profile.priceBandInr[1];
  if (providedPrice == null) {
    assumptions.push(`Price defaults to the ${profile.label} mid-point (${formatInr(priceInr)}).`);
  } else {
    assumptions.push(`Price provided: ${formatInr(priceInr)}.`);
  }

  const providedMonthlyUnits = toNumber(input?.monthlyUnitsYear1);
  const providedYearUnits = toNumber(input?.unitsYear1);
  let monthlyUnits: number;
  if (providedMonthlyUnits != null && providedMonthlyUnits > 0) {
    monthlyUnits = providedMonthlyUnits;
  } else if (providedYearUnits != null && providedYearUnits > 0) {
    monthlyUnits = providedYearUnits / 12;
  } else {
    monthlyUnits = profile.monthlyUnitsYear1;
    assumptions.push(
      `Year-1 volume defaults to ${profile.monthlyUnitsYear1} units/month for ${profile.label}.`,
    );
  }

  const providedGrowth = toNumber(input?.growthRate);
  const growthRate = providedGrowth != null ? Math.min(5, Math.max(0, providedGrowth)) : 0.6;
  assumptions.push(
    `Annual unit growth assumed at ${round(growthRate * 100, 1)}% in years 2 and 3.`,
  );

  const providedVariable = toNumber(input?.variableCostPerUnit);
  const variableCostPerUnit =
    providedVariable != null && providedVariable >= 0
      ? providedVariable
      : Math.round(priceInr * 0.4);
  assumptions.push(
    providedVariable != null
      ? `Variable cost per unit provided: ${formatInr(variableCostPerUnit)}.`
      : 'Variable cost assumed at 40% of price (delivery, servicing, transaction costs).',
  );

  const providedFixed = toNumber(input?.fixedCostsMonthly);
  const fixedCostsMonthly =
    providedFixed != null && providedFixed >= 0 ? providedFixed : profile.fixedCostsMonthlyInr;
  assumptions.push(
    providedFixed != null
      ? `Monthly fixed costs provided: ${formatInr(fixedCostsMonthly)}.`
      : `Monthly fixed costs default to ${formatInr(fixedCostsMonthly)} for ${profile.label}.`,
  );

  const providedMarketing = toNumber(input?.marketingPctOfRevenue);
  const marketingPct =
    providedMarketing != null ? Math.min(1, Math.max(0, providedMarketing)) : 0.15;
  assumptions.push(`Marketing spend assumed at ${round(marketingPct * 100, 1)}% of revenue.`);

  const contributionMargin = priceInr - variableCostPerUnit;
  const contributionMarginPct = priceInr > 0 ? round((contributionMargin / priceInr) * 100, 1) : 0;
  const providedCac = toNumber(input?.cacInr);
  const cacInr = providedCac != null && providedCac >= 0 ? providedCac : Math.round(priceInr * 1.5);
  const ltvInr = contributionMargin * 12;
  const ltvToCac = cacInr > 0 ? round(ltvInr / cacInr, 2) : 0;
  const paybackMonths =
    contributionMargin > 0 && cacInr > 0 ? round(cacInr / contributionMargin, 1) : null;

  const projections: FinancialResult['projections'] = [];
  let units = monthlyUnits * 12;
  for (let year = 1; year <= 3; year += 1) {
    if (year > 1) {
      units = units * (1 + growthRate);
    }
    const roundedUnits = Math.round(units);
    const revenueInr = Math.round(roundedUnits * priceInr);
    const variableCostsInr = Math.round(roundedUnits * variableCostPerUnit);
    const grossProfitInr = revenueInr - variableCostsInr;
    const marketingInr = Math.round(revenueInr * marketingPct);
    const fixedCostsInr = Math.round(fixedCostsMonthly * 12);
    const ebitdaInr = grossProfitInr - marketingInr - fixedCostsInr;
    projections.push({
      year,
      units: roundedUnits,
      revenueInr,
      variableCostsInr,
      grossProfitInr,
      marketingInr,
      fixedCostsInr,
      ebitdaInr,
      marginPct: revenueInr > 0 ? round((ebitdaInr / revenueInr) * 100, 1) : 0,
    });
  }

  const breakEvenUnitsPerMonth =
    contributionMargin > 0 ? Math.ceil(fixedCostsMonthly / contributionMargin) : 0;
  const breakEvenRevenueInr = Math.round(breakEvenUnitsPerMonth * priceInr);

  const year1 = projections[0];
  const providedAsk = toNumber(input?.fundingAskInr);
  let amountInr: number;
  if (providedAsk != null && providedAsk >= 0) {
    amountInr = providedAsk;
    assumptions.push(`Funding ask provided: ${formatInr(amountInr)}.`);
  } else {
    const shortfall = year1.fixedCostsInr + year1.marketingInr - year1.grossProfitInr;
    amountInr = shortfall > 0 ? Math.ceil((shortfall * 1.2) / 10000) * 10000 : 0;
    assumptions.push(
      amountInr > 0
        ? 'Funding ask = 1.2 × Year-1 operating shortfall (fixed + marketing − gross profit), rounded up to ₹10,000.'
        : 'Year-1 operations are self-funded on these assumptions; no external ask computed.',
    );
  }

  const useOfFunds = [
    { category: 'Product and technology', pct: 30 },
    { category: 'Marketing and sales', pct: 30 },
    { category: 'Operations and team', pct: 25 },
    { category: 'Working capital and compliance', pct: 15 },
  ].map((item) => ({
    ...item,
    amountInr: Math.round((amountInr * item.pct) / 100),
  }));

  const monthlyBurn = fixedCostsMonthly + year1.marketingInr / 12 - year1.grossProfitInr / 12;
  const runwayMonths =
    amountInr > 0 && monthlyBurn > 0 ? round(amountInr / monthlyBurn, 1) : amountInr > 0 ? null : 0;

  return {
    currency: 'INR',
    assumptions,
    unitEconomics: {
      priceInr,
      variableCostPerUnitInr: variableCostPerUnit,
      contributionMarginInr: contributionMargin,
      contributionMarginPct,
      cacInr,
      ltvInr,
      ltvToCac,
      paybackMonths,
    },
    projections,
    breakEven: {
      monthlyFixedCostsInr: fixedCostsMonthly,
      breakEvenUnitsPerMonth,
      breakEvenRevenueInr,
    },
    fundingAsk: {
      amountInr,
      formatted: formatInr(amountInr),
      useOfFunds,
      runwayMonths,
    },
  };
}

export interface BusinessPlanInput extends FinancialInput {
  title?: unknown;
  team?: unknown;
  founder?: unknown;
  location?: unknown;
  problem?: unknown;
  solution?: unknown;
  customerSegment?: unknown;
  businessModel?: unknown;
  marketing?: unknown;
  operations?: unknown;
  milestones?: unknown;
  includeFinancials?: unknown;
  market?: unknown;
}

export interface BusinessPlanResult {
  title: string;
  idea: string;
  sector: { key: SectorKey; label: string };
  currency: 'INR';
  sections: Array<{ id: string; title: string; content: string }>;
  financials: FinancialResult | null;
  validation: IdeaValidationResult;
  disclaimer: string;
}

function sectionText(value: unknown, fallback: string): string {
  const text = asString(value);
  return text || fallback;
}

export function generateBusinessPlan(input: BusinessPlanInput): BusinessPlanResult {
  const idea = ideaText(input?.idea);
  const validation = validateIdea({ idea, market: input?.market });
  const sectorKey = validation.sector.key;
  const profile = SECTOR_PROFILES[sectorKey];
  const includeFinancials = input?.includeFinancials !== false;
  const financials = includeFinancials ? computeFinancials({ ...input, idea }) : null;
  const title =
    asString(input?.title) ||
    (idea ? `${idea.split(/[.!?\n]/)[0].slice(0, 80)} — Business Plan` : 'Business Plan');
  const location = asString(input?.location) || 'India';
  const team = asString(input?.team) || asString(input?.founder);
  const priceInr = financials?.unitEconomics.priceInr ?? validation.pricing.recommendedPriceInr;
  const pricingLines = validation.pricing.suggestions
    .map((tier) => `${tier.tier}: ${formatInr(tier.priceInr)} (${tier.billingCycle})`)
    .join('\n- ');
  const projectionLines = financials
    ? financials.projections
        .map(
          (year) =>
            `Year ${year.year}: ${year.units} units, revenue ${formatInr(year.revenueInr)}, EBITDA ${formatInr(year.ebitdaInr)} (${year.marginPct}%)`,
        )
        .join('\n- ')
    : '';

  const sections: BusinessPlanResult['sections'] = [];
  const add = (id: string, heading: string, content: string) =>
    sections.push({ id, title: heading, content: content.trim() });

  add(
    'executive_summary',
    'Executive Summary',
    `This business plan covers "${idea || 'the proposed venture'}" in the ${profile.label} sector, operating from ${location}. ` +
      `The opportunity is sized at TAM ${validation.marketSizing.formatted.tam}, SAM ${validation.marketSizing.formatted.sam} and SOM ${validation.marketSizing.formatted.som} (planning estimates with stated assumptions). ` +
      `Validation score: ${validation.scorecard.total}/100 with recommendation ${validation.recommendation.verdict}. ` +
      (financials
        ? `The 3-year projection shows Year-1 revenue of ${formatInr(financials.projections[0].revenueInr)} and a funding ask of ${financials.fundingAsk.formatted}.`
        : 'Financial projections are not included in this version.'),
  );

  add(
    'problem',
    'Problem Statement',
    sectionText(
      input?.problem,
      `Target customers in ${location} currently manage the ${profile.label.toLowerCase()} need through manual, fragmented or costly alternatives. The core pain is time, cost and lack of trust/transparency. Validate this problem statement with 15-20 customer interviews before scaling spend.`,
    ),
  );

  add(
    'solution',
    'Proposed Solution',
    sectionText(
      input?.solution,
      `A focused ${profile.label.toLowerCase()} product/service for "${idea || 'the target customer'}" that removes friction through a simple, India-ready experience (local language, UPI payments and mobile-first onboarding). Start with a narrow MVP and measure one core outcome.`,
    ),
  );

  add(
    'market',
    'Market Opportunity',
    `Sector: ${profile.label}. Target market: ${location}. ` +
      `TAM: ${validation.marketSizing.formatted.tam}; SAM: ${validation.marketSizing.formatted.sam}; SOM (3 years): ${validation.marketSizing.formatted.som}. ` +
      `Assumptions:\n- ${validation.marketSizing.assumptions.join('\n- ')}`,
  );

  add(
    'product',
    'Product / Service',
    `Core offering: ${idea || 'MVP defined with the founding team'}.\n` +
      `MVP scope: one customer segment, one core workflow, mobile-first UI, local language support and UPI/cash-friendly payments.\n` +
      `Key product milestones: prototype → paid pilot with 20-50 customers → iterate on retention → expand features.`,
  );

  add(
    'business_model',
    'Business Model',
    sectionText(
      input?.businessModel,
      `Revenue model: ${validation.pricing.model}. Recommended standard price: ${formatInr(priceInr)}. ` +
        `Pricing tiers:\n- ${pricingLines}.\n` +
        `Track unit contribution margin, repeat purchase/retention and payback period from month one.`,
    ),
  );

  add(
    'marketing',
    'Marketing and Sales',
    sectionText(
      input?.marketing,
      `Start with one city/state and a narrow segment. Channels: local WhatsApp/community groups, referrals, partnerships with existing offline players, and a simple landing page with UPI payment link. ` +
        `Budget marketing at ${financials ? round((financials.projections[0].marketingInr / Math.max(1, financials.projections[0].revenueInr)) * 100, 1) : 15}% of revenue and review CAC monthly.`,
    ),
  );

  add(
    'operations',
    'Operations Plan',
    sectionText(
      input?.operations,
      `Operate as a lean ${profile.label.toLowerCase()} venture from ${location}. Register the entity (proprietorship/LLP/Private Limited as appropriate), obtain GST if applicable and complete Udyam registration. ` +
        `Document SOPs for onboarding, delivery, customer support and payments. ${profile.regulatoryMitigation}`,
    ),
  );

  add(
    'team',
    'Team',
    team
      ? `Founding team: ${team}. Define clear owners for product, growth, operations and finance/compliance.`
      : `Founding team details are not yet provided. Add founder names, relevant experience and the key roles needed in the first 12 months (product, growth, operations, finance/compliance).`,
  );

  add(
    'financials',
    'Financial Projections',
    financials
      ? `All figures in INR, based on stated assumptions:\n- ${financials.assumptions.join('\n- ')}\n\n` +
          `Unit economics: price ${formatInr(financials.unitEconomics.priceInr)}, variable cost ${formatInr(financials.unitEconomics.variableCostPerUnitInr)}, contribution margin ${formatInr(financials.unitEconomics.contributionMarginInr)} (${financials.unitEconomics.contributionMarginPct}%).\n` +
          `Break-even: ${financials.breakEven.breakEvenUnitsPerMonth} units/month (${formatInr(financials.breakEven.breakEvenRevenueInr)}/month).\n\n` +
          `3-year projection:\n- ${projectionLines}`
      : 'Financial projections were excluded (includeFinancials=false). Enable them for 3-year projections, unit economics and funding ask.',
  );

  add(
    'funding_ask',
    'Funding Ask',
    financials
      ? `Funding ask: ${financials.fundingAsk.formatted}. Use of funds:\n- ${financials.fundingAsk.useOfFunds
          .map((item) => `${item.category}: ${item.pct}% (${formatInr(item.amountInr)})`)
          .join('\n- ')}.\n` +
          (financials.fundingAsk.runwayMonths != null
            ? `Estimated runway: ${financials.fundingAsk.runwayMonths} months.`
            : 'Runway depends on hiring and growth spend; revisit monthly.')
      : 'Funding requirement is not computed because financials are excluded. Add financial assumptions or use MSME/MUDRA/Startup India schemes from the scheme matcher.',
  );

  add(
    'risks',
    'Risks and Mitigation',
    validation.risks
      .map(
        (risk) =>
          `- [${risk.severity.toUpperCase()}] ${risk.category}: ${risk.risk} Mitigation: ${risk.mitigation}`,
      )
      .join('\n'),
  );

  add(
    'milestones',
    'Milestones',
    sectionText(
      input?.milestones,
      `- Month 0-3: Complete customer interviews, finalise MVP scope, register entity/GST/Udyam.\n` +
        `- Month 3-6: Launch MVP in one city, acquire first 25 paying customers, validate pricing.\n` +
        `- Month 6-12: Improve retention, formalise operations, hit monthly break-even volume (${financials ? financials.breakEven.breakEvenUnitsPerMonth : 'target'} units/month).\n` +
        `- Month 12-24: Expand to a second city/segment, strengthen team, review scheme/loan eligibility.`,
    ),
  );

  return {
    title,
    idea,
    sector: { key: sectorKey, label: profile.label },
    currency: 'INR',
    sections,
    financials,
    validation,
    disclaimer:
      'Template-generated draft plan with deterministic planning assumptions. Verify financial, legal, tax and scheme eligibility details with a qualified professional and official guidelines.',
  };
}

/* ------------------------------------------------------------------ */
/* F2: Scheme matcher                                                   */
/* ------------------------------------------------------------------ */

export interface SchemeDefinition {
  id: string;
  name: string;
  provider: string;
  category: string;
  description: string;
  benefits: string[];
  eligibilitySummary: string;
  website: string;
}

export const SCHEMES: SchemeDefinition[] = [
  {
    id: 'startup_india',
    name: 'Startup India (DPIIT Recognition)',
    provider: 'DPIIT, Government of India',
    category: 'startup_recognition',
    description:
      'DPIIT recognition for eligible startups plus access to tax benefits, self-certification, startup India seed fund and easier public procurement.',
    benefits: [
      'DPIIT startup recognition certificate',
      'Income tax exemption eligibility under 80-IAC (subject to IMB approval)',
      'Self-certification of compliance and Startup India Seed Fund access',
    ],
    eligibilitySummary:
      'Registered entity (Private Limited, LLP or registered partnership), incorporated within the last 10 years, turnover not exceeding ₹100 crore in any financial year, and not formed by splitting/reconstructing an existing business.',
    website: 'https://www.startupindia.gov.in',
  },
  {
    id: 'mudra_shishu',
    name: 'PMMY MUDRA — Shishu',
    provider: 'MUDRA / Banks and MFIs',
    category: 'micro_loan',
    description:
      'Collateral-free micro loan up to ₹50,000 for non-farm income-generating micro enterprises.',
    benefits: ['Loan up to ₹50,000', 'Collateral-free', 'Flexible repayment up to 5 years'],
    eligibilitySummary:
      'Non-farm income-generating micro/small enterprise; loan amount up to ₹50,000; Indian citizen with a viable business plan.',
    website: 'https://www.mudra.org.in',
  },
  {
    id: 'mudra_kishore',
    name: 'PMMY MUDRA — Kishore',
    provider: 'MUDRA / Banks and MFIs',
    category: 'micro_loan',
    description:
      'Collateral-free micro loan from ₹50,001 to ₹5 lakh for non-farm micro enterprises.',
    benefits: ['Loan from ₹50,001 to ₹5 lakh', 'Collateral-free', 'Working capital or term loan'],
    eligibilitySummary:
      'Non-farm income-generating micro/small enterprise; loan amount between ₹50,001 and ₹5,00,000.',
    website: 'https://www.mudra.org.in',
  },
  {
    id: 'mudra_tarun',
    name: 'PMMY MUDRA — Tarun',
    provider: 'MUDRA / Banks and MFIs',
    category: 'micro_loan',
    description:
      'Collateral-free micro loan from ₹5,00,001 to ₹10 lakh for non-farm micro enterprises.',
    benefits: [
      'Loan from ₹5,00,001 to ₹10 lakh',
      'Collateral-free',
      'Term loan or working capital',
    ],
    eligibilitySummary:
      'Non-farm income-generating micro/small enterprise; loan amount between ₹5,00,001 and ₹10,00,000.',
    website: 'https://www.mudra.org.in',
  },
  {
    id: 'pmegp',
    name: 'Prime Minister Employment Generation Programme (PMEGP)',
    provider: 'KVIC, Ministry of MSME',
    category: 'subsidy_credit',
    description:
      'Credit-linked subsidy for setting up new micro enterprises in manufacturing or service sectors.',
    benefits: [
      'Margin money subsidy up to 35% of project cost (category/rural dependent)',
      'Manufacturing project cost up to ₹50 lakh; service up to ₹20 lakh',
      'Bank credit for the balance project cost',
    ],
    eligibilitySummary:
      'Individual aged 18+ or registered institution; new micro enterprise in manufacturing (project up to ₹50 lakh) or service (project up to ₹20 lakh); subsidy 15-25% general and 25-35% special categories (rural/urban differs).',
    website: 'https://www.kviconline.gov.in/pmegpeportal',
  },
  {
    id: 'standup_india',
    name: 'Standup India Scheme',
    provider: 'SIDBI / Scheduled Commercial Banks',
    category: 'startup_loan',
    description:
      'Bank loans between ₹10 lakh and ₹1 crore for greenfield enterprises promoted by SC/ST or woman entrepreneurs.',
    benefits: [
      'Composite loan from ₹10 lakh to ₹1 crore',
      'Coverage up to 85% of project cost',
      'Handholding and credit guarantee support',
    ],
    eligibilitySummary:
      'SC/ST or woman entrepreneur aged 18+, greenfield enterprise in manufacturing, trading or services, loan between ₹10 lakh and ₹1 crore; at least one SC/ST or woman borrower per bank branch.',
    website: 'https://www.standupmitra.in',
  },
  {
    id: 'msme_udyam',
    name: 'MSME / Udyam Registration',
    provider: 'Ministry of MSME',
    category: 'registration',
    description:
      'Official MSME registration (Udyam) that unlocks MSME schemes, priority-sector credit, delayed-payment protection and collateral-free loans.',
    benefits: [
      'Udyam registration certificate',
      'Priority sector lending and MSME credit schemes',
      'Protection against delayed payments and access to CGTMSE',
    ],
    eligibilitySummary:
      'Micro: investment ≤ ₹2.5 crore and turnover ≤ ₹10 crore; Small: ≤ ₹25 crore and ≤ ₹100 crore; Medium: ≤ ₹125 crore and ≤ ₹500 crore (revised thresholds effective April 2025).',
    website: 'https://udyamregistration.gov.in',
  },
  {
    id: 'cgtmse',
    name: 'Credit Guarantee Fund Trust for Micro and Small Enterprises (CGTMSE)',
    provider: 'CGTMSE (Ministry of MSME & SIDBI)',
    category: 'credit_guarantee',
    description:
      'Collateral-free credit guarantee cover to banks/lenders for credit facilities extended to eligible MSEs.',
    benefits: [
      'Collateral-free and third-party-guarantee-free credit',
      'Guarantee cover up to ₹5 crore credit facility',
      'Guarantee up to 75%-85% of default (category dependent)',
    ],
    eligibilitySummary:
      'New and existing MSEs (manufacturing, service, retail, trading as applicable) with a credit facility up to ₹5 crore; MSE must be registered/eligible under MSMED Act.',
    website: 'https://www.cgtmse.in',
  },
  {
    id: 'pm_vishwakarma',
    name: 'PM Vishwakarma Scheme',
    provider: 'Ministry of MSME',
    category: 'artisan_support',
    description:
      'Support for traditional artisans and craftspeople across 18 trades with toolkit incentive, skilling and collateral-free credit.',
    benefits: [
      'Toolkit incentive up to ₹15,000',
      'Collateral-free credit up to ₹3 lakh (first tranche ₹1 lakh at 5%)',
      'Skill training stipend and digital/marketing support',
    ],
    eligibilitySummary:
      'Artisan/craftsperson in one of the 18 notified trades, aged 18+, not availing similar central/state schemes; family-based traditional occupation.',
    website: 'https://pmvishwakarma.gov.in',
  },
  {
    id: 'state_startup_policy',
    name: 'State Startup Policy',
    provider: 'Respective State Government',
    category: 'state_policy',
    description:
      'State-level startup policies offer seed grants, reimbursement of IP/patent costs, marketing support, rent subsidy and state startup recognition.',
    benefits: [
      'Seed funding / grant up to state-specific limits',
      'Reimbursement of patent, certification and marketing costs',
      'State startup recognition and incubation support',
    ],
    eligibilitySummary:
      'Startup registered and operating in the state, recognised by the state startup nodal agency; specific benefits and limits vary by state policy.',
    website: 'https://www.startupindia.gov.in',
  },
];

export function getSchemeCatalog(): SchemeDefinition[] {
  return SCHEMES.map((scheme) => ({
    ...scheme,
    benefits: [...scheme.benefits],
  }));
}

export interface SchemeMatchProfile {
  entityType?: string;
  age?: number | null;
  gender?: string;
  category?: string;
  state?: string;
  sector?: string;
  stage?: string;
  udyamRegistered?: boolean | null;
  turnoverInr?: number | null;
  investmentInr?: number | null;
  loanAmountInr?: number | null;
  yearsInOperation?: number | null;
  artisanTrade?: string;
  womenOwned?: boolean | null;
}

type MatchStatus = 'eligible' | 'likely' | 'needs_info' | 'not_eligible';

interface SchemeEvaluation {
  status: MatchStatus;
  reasons: string[];
  missing: string[];
}

const SPECIAL_CATEGORIES = new Set(['sc', 'st', 'obc', 'minority', 'women', 'pwd', 'divyangjan']);
const REGISTERED_ENTITIES = new Set([
  'pvt_ltd',
  'private_limited',
  'private limited',
  'llp',
  'partnership',
  'registered_partnership',
  'registered partnership',
  'company',
]);
const ARTISAN_TRADES = [
  'carpenter',
  'boat maker',
  'armourer',
  'blacksmith',
  'hammer',
  'tool kit maker',
  'lock maker',
  'goldsmith',
  'potter',
  'sculptor',
  'stone carver',
  'cobbler',
  'mason',
  'basket',
  'mat',
  'coir',
  'tailor',
  'barber',
  'washerman',
  'dhobi',
  'malakar',
  'garland',
  'coconut',
  'fishing',
  'locksmith',
  'artisan',
  'handicraft',
  'weaver',
  'craft',
];

function normalizeProfile(raw: unknown): SchemeMatchProfile {
  const record = asRecord(raw);
  const entityType = asString(record.entityType ?? record.businessType ?? record.entity)
    .toLowerCase()
    .replace(/\s+/g, '_');
  const gender = asString(
    record.gender ?? (record.womenOwned === true ? 'female' : ''),
  ).toLowerCase();
  const category = asString(record.category ?? record.socialCategory).toLowerCase();
  const state = asString(record.state);
  const sector = asString(record.sector ?? record.industry ?? record.businessSector).toLowerCase();
  const stage = asString(record.stage ?? record.businessStage).toLowerCase();
  const age = toNumber(record.age ?? record.founderAge);
  const udyamRaw = record.udyamRegistered ?? record.udyam;
  const udyamRegistered =
    typeof udyamRaw === 'boolean'
      ? udyamRaw
      : udyamRaw == null
        ? null
        : /^(true|yes|1)$/i.test(asString(udyamRaw));
  return {
    entityType: entityType || undefined,
    age,
    gender: gender || undefined,
    category: category || undefined,
    state: state || undefined,
    sector: sector || undefined,
    stage: stage || undefined,
    udyamRegistered,
    turnoverInr: toNumber(record.turnoverInr ?? record.turnover ?? record.annualTurnoverInr),
    investmentInr: toNumber(record.investmentInr ?? record.investment ?? record.projectCostInr),
    loanAmountInr: toNumber(
      record.loanAmountInr ??
        record.loanAmount ??
        record.fundingNeedInr ??
        record.fundingNeed ??
        record.amountInr,
    ),
    yearsInOperation: toNumber(record.yearsInOperation ?? record.yearsOperating),
    artisanTrade: asString(record.artisanTrade ?? record.trade ?? record.craft).toLowerCase(),
    womenOwned:
      typeof record.womenOwned === 'boolean'
        ? record.womenOwned
        : gender === 'female' || gender === 'woman' || gender === 'f'
          ? true
          : record.womenOwned == null
            ? null
            : /^(true|yes|1)$/i.test(asString(record.womenOwned)),
  };
}

function isNonFarm(profile: SchemeMatchProfile): boolean {
  if (!profile.sector) {
    return true;
  }
  return !/(farm|agriculture|crop|dairy|livestock|fishing|horticulture)/i.test(profile.sector);
}

function classifyMsme(
  investment: number | null | undefined,
  turnover: number | null | undefined,
): string | null {
  if (investment == null && turnover == null) {
    return null;
  }
  const inv = investment ?? 0;
  const turn = turnover ?? 0;
  if (inv <= 2.5 * CRORE && turn <= 10 * CRORE) {
    return 'micro';
  }
  if (inv <= 25 * CRORE && turn <= 100 * CRORE) {
    return 'small';
  }
  if (inv <= 125 * CRORE && turn <= 500 * CRORE) {
    return 'medium';
  }
  return 'above_medium';
}

function evaluateScheme(id: string, profile: SchemeMatchProfile): SchemeEvaluation {
  const reasons: string[] = [];
  const missing: string[] = [];

  switch (id) {
    case 'startup_india': {
      if (!profile.entityType) {
        missing.push('entityType');
      } else if (!REGISTERED_ENTITIES.has(profile.entityType)) {
        reasons.push(
          'DPIIT recognition requires a Private Limited, LLP or registered partnership, not an unregistered proprietorship.',
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Registered entity type (${profile.entityType}) is acceptable for DPIIT recognition.`,
        );
      }
      if (profile.yearsInOperation == null) {
        missing.push('yearsInOperation (or incorporation year)');
      } else if (profile.yearsInOperation > 10) {
        reasons.push(
          'Entity is more than 10 years old; DPIIT requires incorporation within 10 years.',
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Entity age (${profile.yearsInOperation} years) is within the 10-year window.`,
        );
      }
      if (profile.turnoverInr == null) {
        missing.push('turnoverInr');
      } else if (profile.turnoverInr > 100 * CRORE) {
        reasons.push(
          'Turnover exceeds ₹100 crore in a financial year; DPIIT threshold is ₹100 crore.',
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push('Turnover is within the ₹100 crore DPIIT threshold.');
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push(
        'Apply on Startup India portal for DPIIT recognition and 80-IAC/seed-fund benefits.',
      );
      return { status: 'eligible', reasons, missing };
    }

    case 'mudra_shishu':
    case 'mudra_kishore':
    case 'mudra_tarun': {
      const bounds: Record<string, [number, number]> = {
        mudra_shishu: [0, 50000],
        mudra_kishore: [50001, 500000],
        mudra_tarun: [500001, 1000000],
      };
      const [min, max] = bounds[id];
      if (!profile.sector) {
        missing.push('sector');
      } else if (!isNonFarm(profile)) {
        reasons.push(
          'MUDRA loans are for non-farm income-generating enterprises; farming is excluded.',
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          'Non-farm enterprise activity is eligible for MUDRA.'.replace(
            'MUDRA.',
            `${id.split('_')[1]} band.`,
          ),
        );
      }
      if (profile.loanAmountInr == null) {
        missing.push('loanAmountInr / fundingNeedInr');
      } else if (profile.loanAmountInr < min || profile.loanAmountInr > max) {
        reasons.push(
          `Requested amount ${formatInr(profile.loanAmountInr)} is outside this band (${formatInr(min)}–${formatInr(max)}).`,
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Requested amount ${formatInr(profile.loanAmountInr)} fits the ${id.replace('mudra_', '')} band.`,
        );
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push('Collateral-free MUDRA loan via bank/MFI; keep a simple business plan ready.');
      return { status: 'eligible', reasons, missing };
    }

    case 'pmegp': {
      if (profile.age == null) {
        missing.push('age');
      } else if (profile.age < 18) {
        reasons.push('Applicant must be at least 18 years old for PMEGP.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(`Applicant age (${profile.age}) meets the 18+ requirement.`);
      }
      const sectorLower = profile.sector ?? '';
      const isManufacturing = /(manufactur|production|factory|textile|handicraft)/i.test(
        sectorLower,
      );
      const isService = /(service|trading|retail|food|salon|repair|logistics|transport)/i.test(
        sectorLower,
      );
      const projectCost = profile.investmentInr ?? profile.loanAmountInr;
      if (!profile.sector) {
        missing.push('sector (manufacturing or service)');
      } else if (!isManufacturing && !isService) {
        reasons.push(
          'PMEGP covers new manufacturing or service micro enterprises; classify the sector explicitly.',
        );
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Sector treated as ${isManufacturing ? 'manufacturing (up to ₹50 lakh)' : 'service (up to ₹20 lakh)'}.`,
        );
      }
      if (projectCost == null) {
        missing.push('investmentInr / project cost');
      } else {
        const limit = isManufacturing ? 50 * LAKH : 20 * LAKH;
        if (projectCost > limit) {
          reasons.push(
            `Project cost ${formatInr(projectCost)} exceeds the PMEGP limit of ${formatInr(limit)}.`,
          );
          return { status: 'not_eligible', reasons, missing };
        }
        reasons.push(`Project cost ${formatInr(projectCost)} is within the PMEGP limit.`);
      }
      if (profile.stage === 'operating' && (profile.yearsInOperation ?? 0) > 1) {
        reasons.push(
          'PMEGP is for setting up new units; existing operating units are generally not eligible.',
        );
        return { status: 'not_eligible', reasons, missing };
      }
      if (profile.yearsInOperation == null && !profile.stage) {
        missing.push('stage (new vs existing unit)');
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      const special = SPECIAL_CATEGORIES.has(profile.category ?? '') || profile.womenOwned === true;
      reasons.push(
        `Indicative margin money subsidy: ${special ? '25-35%' : '15-25%'} depending on category and rural/urban location (verify current PMEGP guidelines).`,
      );
      return { status: 'eligible', reasons, missing };
    }

    case 'standup_india': {
      const isWoman =
        profile.womenOwned === true ||
        profile.gender === 'female' ||
        profile.gender === 'woman' ||
        profile.gender === 'f';
      const isScSt = profile.category === 'sc' || profile.category === 'st';
      if (!profile.category && profile.womenOwned == null && !profile.gender) {
        missing.push('category (SC/ST) or gender (woman entrepreneur)');
      } else if (!isWoman && !isScSt) {
        reasons.push('Standup India is only for SC/ST or woman entrepreneurs.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          isWoman
            ? 'Woman entrepreneur is eligible as a target borrower.'
            : 'SC/ST entrepreneur is eligible as a target borrower.',
        );
      }
      if (profile.age == null) {
        missing.push('age');
      } else if (profile.age < 18) {
        reasons.push('Borrower must be at least 18 years old.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push('Age meets the 18+ requirement.');
      }
      if (profile.loanAmountInr == null) {
        missing.push('loanAmountInr (₹10 lakh–₹1 crore)');
      } else if (profile.loanAmountInr < 10 * LAKH || profile.loanAmountInr > 1 * CRORE) {
        reasons.push('Loan must be between ₹10 lakh and ₹1 crore for Standup India.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Loan amount ${formatInr(profile.loanAmountInr)} is within ₹10 lakh–₹1 crore.`,
        );
      }
      if (
        (profile.yearsInOperation != null && profile.yearsInOperation > 0) ||
        profile.stage === 'operating'
      ) {
        reasons.push(
          'Standup India requires a greenfield enterprise (first venture, not an existing operating business).',
        );
        return { status: 'not_eligible', reasons, missing };
      }
      if (profile.yearsInOperation == null && !profile.stage) {
        missing.push('stage (greenfield confirmation)');
      } else if (!missing.includes('stage (greenfield confirmation)')) {
        reasons.push('Greenfield/new venture condition appears satisfied.');
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push('Apply through a scheduled commercial bank or Standup Mitra portal.');
      return { status: 'eligible', reasons, missing };
    }

    case 'msme_udyam': {
      if (!profile.entityType && profile.stage === 'idea') {
        reasons.push(
          'Udyam registration requires an enterprise to be set up; register after entity formation.',
        );
        return { status: 'not_eligible', reasons, missing };
      }
      const size = classifyMsme(profile.investmentInr, profile.turnoverInr);
      if (size === 'above_medium') {
        reasons.push('Investment/turnover exceed the revised MSME medium thresholds.');
        return { status: 'not_eligible', reasons, missing };
      }
      if (profile.investmentInr == null) {
        missing.push('investmentInr');
      }
      if (profile.turnoverInr == null) {
        missing.push('turnoverInr');
      }
      if (size) {
        reasons.push(
          `Classified as ${size} under revised MSMED thresholds (effective April 2025).`,
        );
      }
      if (profile.udyamRegistered === true) {
        reasons.push('Udyam registration is already completed.');
        return { status: 'eligible', reasons, missing: [] };
      }
      reasons.push(
        'Free Udyam registration on the official portal; needed for MSME credit schemes.',
      );
      return missing.length > 0
        ? { status: 'likely', reasons, missing }
        : { status: 'eligible', reasons, missing };
    }

    case 'cgtmse': {
      if (!profile.entityType && profile.udyamRegistered !== true) {
        missing.push('entityType or udyamRegistered');
      } else {
        reasons.push('MSE entity status is indicated and can be verified via Udyam.');
      }
      if (profile.loanAmountInr == null) {
        missing.push('loanAmountInr');
      } else if (profile.loanAmountInr > 5 * CRORE) {
        reasons.push('CGTMSE guarantee cover applies to credit facilities up to ₹5 crore.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push(
          `Credit facility ${formatInr(profile.loanAmountInr)} is within the ₹5 crore CGTMSE cover.`,
        );
      }
      if (profile.stage === 'idea') {
        reasons.push(
          'CGTMSE attaches to an existing/approved credit facility; approach after loan sanction.',
        );
        return { status: 'likely', reasons, missing };
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push('Ask your bank to extend the credit facility under CGTMSE guarantee cover.');
      return { status: 'eligible', reasons, missing };
    }

    case 'pm_vishwakarma': {
      const tradeText = `${profile.artisanTrade ?? ''} ${profile.sector ?? ''}`.toLowerCase();
      const isArtisan = ARTISAN_TRADES.some((trade) => tradeText.includes(trade));
      if (!tradeText.trim()) {
        missing.push('artisanTrade (one of 18 notified trades)');
      } else if (!isArtisan) {
        reasons.push('Trade/sector does not match the 18 PM Vishwakarma artisan trades.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push('Artisan/craft trade matches the PM Vishwakarma trade list.');
      }
      if (profile.age == null) {
        missing.push('age');
      } else if (profile.age < 18) {
        reasons.push('Applicant must be at least 18 years old.');
        return { status: 'not_eligible', reasons, missing };
      } else {
        reasons.push('Age meets the 18+ requirement.');
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push(
        'Register at PM Vishwakarma portal via Common Service Centre for toolkit and credit support.',
      );
      return { status: 'eligible', reasons, missing };
    }

    case 'state_startup_policy': {
      if (!profile.state) {
        missing.push('state');
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push(
        `State provided: ${profile.state}. Check the state startup policy and nodal agency for seed grant/IP reimbursement.`,
      );
      if (!profile.entityType) {
        missing.push('entityType');
      }
      if (profile.stage === 'idea') {
        missing.push('registration in state');
        reasons.push(
          'Most state startup policies require the entity to be registered in the state before applying.',
        );
      }
      if (missing.length > 0) {
        return { status: 'needs_info', reasons, missing };
      }
      reasons.push(
        'State-specific eligibility and benefit caps vary; verify on the state nodal agency portal.',
      );
      return { status: 'likely', reasons, missing };
    }

    default:
      return { status: 'not_eligible', reasons: ['Unknown scheme'], missing };
  }
}

export const SCHEME_DOCUMENTS: Record<string, string[]> = {
  startup_india: [
    'Certificate of incorporation / LLP registration',
    'DPIIT Startup India registration',
    'Pitch deck and innovation summary',
    'Financial statements / turnover details',
  ],
  mudra_shishu: [
    'Udyam registration (if available)',
    'KYC (Aadhaar/PAN)',
    'Business plan or quotation for the activity',
    'Bank account statements',
  ],
  mudra_kishore: [
    'Udyam registration (if available)',
    'KYC (Aadhaar/PAN)',
    'Business plan or quotation for the activity',
    'Bank account statements',
  ],
  mudra_tarun: [
    'Udyam registration (if available)',
    'KYC (Aadhaar/PAN)',
    'Business plan or quotation for the activity',
    'Bank account statements',
  ],
  pmegp: [
    'Project report / DPR',
    'Udyam registration (after setup)',
    'KYC and education/skill proof',
    'Caste/special category certificate (if claiming higher subsidy)',
    'Quotations for machinery',
  ],
  standup_india: [
    'SC/ST or woman entrepreneur proof',
    'Greenfield business plan',
    'KYC and address proof',
    'Project cost estimate / quotations',
  ],
  msme_udyam: [
    'Aadhaar of proprietor/authorised signatory',
    'PAN of enterprise',
    'Bank account details',
    'Investment and turnover figures',
  ],
  cgtmse: [
    'Udyam registration',
    'Term loan sanction letter',
    'Project report / financial statements',
    'Bank documents for guarantee cover',
  ],
  pm_vishwakarma: [
    'Aadhaar and mobile number',
    'Bank account details',
    'Trade/skill declaration or artisan proof',
    'Ration card / address proof',
  ],
  state_startup_policy: [
    'State entity registration / incorporation',
    'State startup registration or nodal agency form',
    'Pitch deck and financial summary',
    'Patent/IP documents (if claiming reimbursement)',
  ],
};

const MATCH_SCORE_BY_STATUS: Record<MatchStatus, number> = {
  eligible: 100,
  likely: 70,
  needs_info: 45,
  not_eligible: 0,
};

export interface SchemeMatchItem extends SchemeDefinition {
  status: MatchStatus;
  eligible: boolean;
  /** Deterministic status score: eligible 100, likely 70, needs_info 45, not_eligible 0. */
  matchScore: number;
  reasons: string[];
  missing: string[];
  documents: string[];
}

export interface SchemeChecklistItem {
  document: string;
  schemes: string[];
}

export interface SchemeMatchResult {
  profile: SchemeMatchProfile;
  matches: SchemeMatchItem[];
  summary: {
    eligible: number;
    likely: number;
    needsInfo: number;
    notEligible: number;
  };
  /** Deduplicated document checklist across eligible, likely and needs-info schemes. */
  checklist: SchemeChecklistItem[];
  disclaimer: string;
}

export function matchSchemes(rawProfile: unknown): SchemeMatchResult {
  const profile = normalizeProfile(rawProfile);
  const order: Record<MatchStatus, number> = {
    eligible: 0,
    likely: 1,
    needs_info: 2,
    not_eligible: 3,
  };
  const matches: SchemeMatchItem[] = SCHEMES.map((scheme, index) => {
    const evaluation = evaluateScheme(scheme.id, profile);
    return {
      scheme,
      index,
      evaluation,
    };
  })
    .sort((a, b) => order[a.evaluation.status] - order[b.evaluation.status] || a.index - b.index)
    .map(({ scheme, evaluation }) => ({
      ...scheme,
      benefits: [...scheme.benefits],
      status: evaluation.status,
      eligible: evaluation.status === 'eligible',
      matchScore: MATCH_SCORE_BY_STATUS[evaluation.status],
      reasons: evaluation.reasons,
      missing: evaluation.missing,
      documents: [...(SCHEME_DOCUMENTS[scheme.id] ?? [])],
    }));

  const summary = {
    eligible: matches.filter((item) => item.status === 'eligible').length,
    likely: matches.filter((item) => item.status === 'likely').length,
    needsInfo: matches.filter((item) => item.status === 'needs_info').length,
    notEligible: matches.filter((item) => item.status === 'not_eligible').length,
  };

  const checklistMap = new Map<string, string[]>();
  for (const match of matches) {
    if (match.status === 'not_eligible') {
      continue;
    }
    for (const document of match.documents) {
      const schemes = checklistMap.get(document) ?? [];
      if (!schemes.includes(match.name)) {
        schemes.push(match.name);
      }
      checklistMap.set(document, schemes);
    }
  }
  const checklist: SchemeChecklistItem[] = Array.from(checklistMap.entries()).map(
    ([document, schemes]) => ({ document, schemes }),
  );

  return {
    profile,
    matches,
    summary,
    checklist,
    disclaimer:
      'Eligibility is a deterministic screening based on the profile supplied and simplified scheme rules. Final eligibility, loan limits and subsidies are decided by the respective scheme guidelines and lender/nodal agency; verify before applying.',
  };
}
