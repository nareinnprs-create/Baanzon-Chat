export interface TrustSettings {
  noTraining: boolean;
  piiRedaction: boolean;
  dataResidency: string;
  auditLog: boolean;
}

export const DEFAULT_TRUST_SETTINGS: TrustSettings = {
  noTraining: true,
  piiRedaction: true,
  dataResidency: 'IN',
  auditLog: true,
};

export interface RedactionCounts {
  aadhaar: number;
  pan: number;
  phone: number;
  email: number;
}

export interface RedactResult {
  text: string;
  redactions: RedactionCounts;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const PHONE_RE = /\b(?:\+91[\s-]?|0)?[6-9]\d{9}\b/g;

/** Masks Aadhaar, PAN, Indian mobile numbers and emails. Order matters: email and
 *  PAN tokens contain letters, so the numeric patterns cannot re-match them. */
export function redactPII(input: string): RedactResult {
  const text = String(input ?? '');
  const redactions: RedactionCounts = { aadhaar: 0, pan: 0, phone: 0, email: 0 };
  const replaced = text
    .replace(EMAIL_RE, () => {
      redactions.email += 1;
      return '[EMAIL_REDACTED]';
    })
    .replace(PAN_RE, () => {
      redactions.pan += 1;
      return '[PAN_REDACTED]';
    })
    .replace(AADHAAR_RE, () => {
      redactions.aadhaar += 1;
      return '[AADHAAR_REDACTED]';
    })
    .replace(PHONE_RE, () => {
      redactions.phone += 1;
      return '[PHONE_REDACTED]';
    });
  return { text: replaced, redactions };
}

export function countRedactions(redactions: RedactionCounts): number {
  return redactions.aadhaar + redactions.pan + redactions.phone + redactions.email;
}

function readBoolean(value: unknown, key: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`${key} must be a boolean`);
  }
  return value;
}

export function normalizeTrustSettings(
  input: Record<string, unknown> | null | undefined,
  base: TrustSettings = DEFAULT_TRUST_SETTINGS,
): TrustSettings {
  const source = input ?? {};
  const noTraining = readBoolean(source.noTraining, 'noTraining');
  const piiRedaction = readBoolean(source.piiRedaction, 'piiRedaction');
  const auditLog = readBoolean(source.auditLog, 'auditLog');
  let dataResidency = base.dataResidency;
  if (source.dataResidency !== undefined) {
    if (typeof source.dataResidency !== 'string') {
      throw new Error('dataResidency must be a string');
    }
    const normalized = source.dataResidency.trim().toUpperCase();
    if (normalized !== 'IN' && normalized !== 'GLOBAL') {
      throw new Error('dataResidency must be IN or GLOBAL');
    }
    dataResidency = normalized;
  }
  return {
    noTraining: noTraining ?? base.noTraining,
    piiRedaction: piiRedaction ?? base.piiRedaction,
    dataResidency,
    auditLog: auditLog ?? base.auditLog,
  };
}

interface TrustedSource {
  label: string;
  category: string;
  guidance: string;
  aliases: string[];
}

const TRUSTED_SOURCES: TrustedSource[] = [
  {
    label: 'ICMR',
    category: 'health',
    guidance: 'Indian Council of Medical Research guidance',
    aliases: ['icmr', 'indian council of medical research'],
  },
  {
    label: 'WHO',
    category: 'health',
    guidance: 'World Health Organization guidance',
    aliases: ['who', 'world health organization'],
  },
  {
    label: 'MoHFW',
    category: 'health',
    guidance: 'Ministry of Health and Family Welfare advisories',
    aliases: ['mohfw', 'ministry of health and family welfare'],
  },
  {
    label: 'NMC',
    category: 'health',
    guidance: 'National Medical Commission standards',
    aliases: ['nmc', 'national medical commission'],
  },
  {
    label: 'Ayushman Bharat',
    category: 'health',
    guidance: 'Ayushman Bharat scheme guidelines',
    aliases: ['ayushman bharat', 'pmjay'],
  },
  {
    label: 'DPIIT',
    category: 'business',
    guidance: 'Department for Promotion of Industry and Internal Trade',
    aliases: ['dpiit'],
  },
  {
    label: 'Startup India',
    category: 'business',
    guidance: 'Startup India / DPIIT recognition portal',
    aliases: ['startup india', 'startupindia'],
  },
  {
    label: 'GST',
    category: 'tax',
    guidance: 'GST Council / GST portal notifications',
    aliases: ['gst', 'gstin', 'gst council', 'goods and services tax'],
  },
  {
    label: 'Income Tax',
    category: 'tax',
    guidance: 'Income Tax Department, Government of India',
    aliases: ['income tax department', 'incometax', 'cbdt'],
  },
  {
    label: 'RBI',
    category: 'finance',
    guidance: 'Reserve Bank of India circulars',
    aliases: ['rbi', 'reserve bank of india'],
  },
  {
    label: 'SEBI',
    category: 'finance',
    guidance: 'Securities and Exchange Board of India',
    aliases: ['sebi', 'securities and exchange board of india'],
  },
  {
    label: 'IRDAI',
    category: 'finance',
    guidance: 'Insurance Regulatory and Development Authority of India',
    aliases: ['irdai'],
  },
  {
    label: 'UGC',
    category: 'education',
    guidance: 'University Grants Commission regulations',
    aliases: ['ugc', 'university grants commission'],
  },
  {
    label: 'AICTE',
    category: 'education',
    guidance: 'All India Council for Technical Education',
    aliases: ['aicte'],
  },
  {
    label: 'Ministry of Education',
    category: 'education',
    guidance: 'Ministry of Education, Government of India',
    aliases: ['ministry of education'],
  },
  {
    label: 'MSME',
    category: 'business',
    guidance: 'MSME / Udyam registration portal',
    aliases: ['msme', 'udyam'],
  },
  {
    label: 'MCA',
    category: 'business',
    guidance: 'Ministry of Corporate Affairs filings',
    aliases: ['mca', 'ministry of corporate affairs'],
  },
  {
    label: 'EPFO',
    category: 'business',
    guidance: 'Employees Provident Fund Organisation',
    aliases: ['epfo', 'epfindia'],
  },
  {
    label: 'FSSAI',
    category: 'health',
    guidance: 'Food Safety and Standards Authority of India',
    aliases: ['fssai'],
  },
  {
    label: 'CDSCO',
    category: 'health',
    guidance: 'Central Drugs Standard Control Organisation',
    aliases: ['cdsco'],
  },
  {
    label: 'NABL',
    category: 'health',
    guidance: 'National Accreditation Board for Testing and Calibration Laboratories',
    aliases: ['nabl'],
  },
  {
    label: 'NABH',
    category: 'health',
    guidance: 'National Accreditation Board for Hospitals and Healthcare Providers',
    aliases: ['nabh'],
  },
  {
    label: 'PubMed',
    category: 'research',
    guidance: 'Peer-reviewed biomedical literature',
    aliases: ['pubmed'],
  },
];

const TRUSTED_DOMAINS: Array<{ domain: string; label: string }> = [
  { domain: 'icmr.gov.in', label: 'ICMR' },
  { domain: 'who.int', label: 'WHO' },
  { domain: 'mohfw.gov.in', label: 'MoHFW' },
  { domain: 'dpiit.gov.in', label: 'DPIIT' },
  { domain: 'startupindia.gov.in', label: 'Startup India' },
  { domain: 'gst.gov.in', label: 'GST' },
  { domain: 'incometax.gov.in', label: 'Income Tax' },
  { domain: 'rbi.org.in', label: 'RBI' },
  { domain: 'sebi.gov.in', label: 'SEBI' },
  { domain: 'irdai.gov.in', label: 'IRDAI' },
  { domain: 'ugc.gov.in', label: 'UGC' },
  { domain: 'aicte-india.org', label: 'AICTE' },
  { domain: 'education.gov.in', label: 'Ministry of Education' },
  { domain: 'msme.gov.in', label: 'MSME' },
  { domain: 'mca.gov.in', label: 'MCA' },
  { domain: 'epfindia.gov.in', label: 'EPFO' },
  { domain: 'fssai.gov.in', label: 'FSSAI' },
  { domain: 'cdsco.gov.in', label: 'CDSCO' },
  { domain: 'nabl-india.org', label: 'NABL' },
  { domain: 'nabh.co', label: 'NABH' },
  { domain: 'pubmed.ncbi.nlm.nih.gov', label: 'PubMed' },
  { domain: 'doi.org', label: 'DOI' },
];

export interface Citation {
  source: string;
  type: 'url' | 'authority' | 'reference';
  recognized: boolean;
  trusted: boolean;
  category?: string;
  guidance?: string;
}

export interface CitationVerification {
  citations: Citation[];
  disclaimers: string[];
  flags: string[];
  trustScore: number;
}

const URL_RE = /https?:\/\/[^\s)<>"']+/gi;
const DOI_RE = /\b10\.\d{4,9}\/[^\s,;]+/gi;
const DOI_SOURCE_RE = /^(?:doi:\s*)?(10\.\d{4,9}\/\S+)$/i;
const ISBN_13_RE = /\b(?:ISBN(?:-13)?:?\s*)?(97[89](?:[\s-]?\d){10})\b/gi;
const ISBN_10_RE = /\bISBN(?:-10)?:?\s*((?:\d[\s-]?){9}[\dXx])\b/gi;

function normalizeIsbn(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += (isbn[i] === 'X' ? 10 : Number(isbn[i])) * (10 - i);
  }
  return sum % 11 === 0;
}

function isValidIsbn13(isbn: string): boolean {
  if (!/^97[89]\d{10}$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

function extractIsbnCandidates(text: string): string[] {
  const candidates: string[] = [];
  const isbn13Spans: Array<[number, number]> = [];
  ISBN_13_RE.lastIndex = 0;
  ISBN_10_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ISBN_13_RE.exec(text)) !== null) {
    candidates.push(match[1]);
    isbn13Spans.push([match.index, ISBN_13_RE.lastIndex]);
  }
  while ((match = ISBN_10_RE.exec(text)) !== null) {
    if (isbn13Spans.some(([start, end]) => match!.index >= start && match!.index < end)) {
      continue;
    }
    candidates.push(match[1]);
  }
  ISBN_13_RE.lastIndex = 0;
  ISBN_10_RE.lastIndex = 0;
  return candidates;
}

function isDoiDomain(domain: string): boolean {
  return domain === 'doi.org' || domain === 'dx.doi.org';
}
const AUTHORITY_BY_ALIAS: Record<string, TrustedSource> = (() => {
  const map: Record<string, TrustedSource> = {};
  for (const source of TRUSTED_SOURCES) {
    for (const alias of source.aliases) {
      map[alias] = source;
    }
  }
  return map;
})();

function aliasMatches(alias: string, text: string): boolean {
  if (alias === 'who') {
    return /\bWHO\b/.test(text) || /world health organization/i.test(text);
  }
  return new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i').test(text);
}

function matchAuthority(source: string): TrustedSource | undefined {
  const lower = source.toLowerCase().trim();
  if (AUTHORITY_BY_ALIAS[lower] && (lower !== 'who' || /\bWHO\b/.test(source))) {
    return AUTHORITY_BY_ALIAS[lower];
  }
  for (const [alias, sourceDef] of Object.entries(AUTHORITY_BY_ALIAS)) {
    if (alias.length >= 3 && aliasMatches(alias, source)) {
      return sourceDef;
    }
  }
  return undefined;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSourceInput(source: unknown): string | null {
  if (typeof source === 'string') {
    const trimmed = source.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (source != null && typeof source === 'object') {
    const record = source as Record<string, unknown>;
    const candidate =
      record.url ??
      record.doi ??
      record.isbn ??
      record.title ??
      record.source ??
      record.publisher ??
      record.name;
    return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : null;
  }
  return null;
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function verifyCitations(input: {
  text: string;
  sources?: unknown[];
}): CitationVerification {
  const text = String(input.text ?? '');
  const rawSources = Array.isArray(input.sources) ? input.sources : [];
  const citations: Citation[] = [];
  const seen = new Set<string>();
  const invalidIsbns: string[] = [];
  const addCitation = (citation: Citation) => {
    const key = `${citation.type}:${citation.source.toLowerCase()}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    citations.push(citation);
  };
  const addDoiCitation = (rawDoi: string) => {
    const doi = rawDoi.replace(/[.,;:)\]]+$/, '');
    if (!doi) {
      return;
    }
    addCitation({
      source: `https://doi.org/${doi}`,
      type: 'reference',
      recognized: true,
      trusted: true,
      category: 'research',
      guidance: 'Peer-reviewed DOI-indexed publication',
    });
  };
  const addIsbnCitations = (value: string) => {
    for (const rawIsbn of extractIsbnCandidates(value)) {
      const isbn = normalizeIsbn(rawIsbn);
      const valid = isbn.length === 13 ? isValidIsbn13(isbn) : isValidIsbn10(isbn);
      if (!valid) {
        invalidIsbns.push(rawIsbn.trim());
      }
      addCitation({
        source: `ISBN ${isbn}`,
        type: 'reference',
        recognized: valid,
        trusted: false,
      });
    }
  };
  const addUrlCitation = (rawUrl: string) => {
    const url = rawUrl.replace(/[.,;:)\]]+$/, '');
    const domain = domainOf(url);
    if (isDoiDomain(domain)) {
      const doi = url.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
      addDoiCitation(doi);
      return;
    }
    const trustedDomain = TRUSTED_DOMAINS.find(
      (entry) => domain === entry.domain || domain.endsWith(`.${entry.domain}`),
    );
    const authority = trustedDomain ? matchAuthority(trustedDomain.label) : undefined;
    addCitation({
      source: url,
      type: 'url',
      recognized: Boolean(trustedDomain),
      trusted: Boolean(trustedDomain),
      ...(authority && { category: authority.category, guidance: authority.guidance }),
    });
  };

  for (const rawUrl of text.match(URL_RE) ?? []) {
    addUrlCitation(rawUrl);
  }

  for (const rawDoi of text.match(DOI_RE) ?? []) {
    addDoiCitation(rawDoi);
  }

  addIsbnCitations(text);

  for (const source of rawSources) {
    const normalized = normalizeSourceInput(source);
    if (!normalized) {
      continue;
    }
    const doiMatch = normalized.match(DOI_SOURCE_RE);
    if (doiMatch) {
      addDoiCitation(doiMatch[1]);
      continue;
    }
    const urlMatch = normalized.match(URL_RE);
    URL_RE.lastIndex = 0;
    if (urlMatch) {
      addUrlCitation(urlMatch[0]);
      continue;
    }
    if (extractIsbnCandidates(normalized).length > 0) {
      addIsbnCitations(normalized);
      continue;
    }
    const authority = matchAuthority(normalized);
    addCitation({
      source: authority ? authority.label : normalized,
      type: 'authority',
      recognized: Boolean(authority),
      trusted: Boolean(authority),
      ...(authority && { category: authority.category, guidance: authority.guidance }),
    });
  }

  for (const source of TRUSTED_SOURCES) {
    for (const alias of source.aliases) {
      if (alias.length < 3) {
        continue;
      }
      if (aliasMatches(alias, text)) {
        addCitation({
          source: source.label,
          type: 'authority',
          recognized: true,
          trusted: true,
          category: source.category,
          guidance: source.guidance,
        });
        break;
      }
    }
  }

  const lowerText = text.toLowerCase();
  const flags: string[] = [];
  for (const isbn of invalidIsbns) {
    flags.push(`invalid_isbn: "${isbn}" fails ISBN checksum`);
  }
  if (!text.trim()) {
    flags.push('empty_text: no text supplied to verify');
  }
  const absoluteRe =
    /\b(100%\s*(?:guaranteed|safe|cure|effective)|guaranteed\s+(?:cure|results?|returns?)|miracle\s+cure|cures?\s+(?:cancer|diabetes|all\s+diseases)|always\s+works|never\s+fails)\b/i;
  const absoluteMatch = absoluteRe.exec(text);
  if (absoluteMatch) {
    flags.push(`absolute_claim: "${absoluteMatch[0]}" needs evidence and qualification`);
  }

  const hasHealthClaim =
    /\b(medicine|dosage|dose|tablet|symptom|disease|treatment|cure|patient|health|vaccine|blood\s+pressure|diabetes|cancer)\b/i.test(
      text,
    );
  const hasFinanceClaim =
    /\b(investment|invest|mutual\s+fund|stock|shares?|returns?|interest\s+rate|loan|insurance|tax\s+saving)\b/i.test(
      text,
    );
  const hasBusinessClaim =
    /\b(scheme|subsidy|grant|gst|invoice|registration|startup|msme|licen[cs]e)\b/i.test(text);
  const hasEducationClaim =
    /\b(exam|university|degree|admission|marksheet|semester|syllabus|scholarship)\b/i.test(text);
  const trustedCategories = new Set(
    citations.filter((citation) => citation.trusted && citation.category).map((c) => c.category),
  );

  if (hasHealthClaim && !trustedCategories.has('health')) {
    flags.push('medical_claim_without_trusted_source: cite ICMR, WHO or MoHFW');
  }
  if (hasFinanceClaim && !trustedCategories.has('finance')) {
    flags.push('financial_claim_without_trusted_source: cite RBI or SEBI');
  }
  if (hasBusinessClaim && !trustedCategories.has('business') && !trustedCategories.has('tax')) {
    flags.push('business_claim_without_trusted_source: cite DPIIT, GST or MSME');
  }
  if (hasEducationClaim && !trustedCategories.has('education')) {
    flags.push('education_claim_without_trusted_source: cite UGC or AICTE');
  }
  if (
    citations.length === 0 &&
    (/\d/.test(text) || /\b(according to|study|research|report)\b/i.test(text))
  ) {
    flags.push('unsourced_claims: add a verifiable source');
  }

  const accordingRe = /according to\s+([A-Z][A-Za-z.& ]{2,48})/g;
  let accordingMatch: RegExpExecArray | null;
  while ((accordingMatch = accordingRe.exec(text)) !== null) {
    const named = accordingMatch[1].trim().replace(/[.,;:]$/, '');
    if (!matchAuthority(named)) {
      flags.push(`unrecognized_source: "${named}" is not a known Indian or global authority`);
    }
  }

  const providedSources = rawSources.map(normalizeSourceInput).filter(Boolean);
  if (providedSources.length > 0 && citations.every((citation) => !citation.recognized)) {
    flags.push('unrecognized_sources: none of the supplied sources match trusted authorities');
  }

  const disclaimers: string[] = [];
  if (hasHealthClaim) {
    disclaimers.push(
      'Not medical advice. Consult a qualified doctor and follow ICMR / WHO / MoHFW guidance.',
    );
  }
  if (hasFinanceClaim) {
    disclaimers.push(
      'Not investment advice. Markets carry risk; consult a SEBI-registered adviser and check RBI rules.',
    );
  }
  if (/\b(gst|tax|itr|invoice|compliance)\b/i.test(lowerText)) {
    disclaimers.push(
      'Not tax or legal advice. Verify on the GST / Income Tax portal or with a CA.',
    );
  }
  if (hasBusinessClaim) {
    disclaimers.push(
      'Verify scheme eligibility and deadlines on the official DPIIT / Startup India / MSME portal.',
    );
  }
  if (hasEducationClaim) {
    disclaimers.push('Verify academic rules against your university, UGC or AICTE guidelines.');
  }
  disclaimers.push('Verify important facts with official Indian government or regulator sources.');

  const recognizedCount = citations.filter((citation) => citation.trusted).length;
  let trustScore = 100 - flags.length * 15;
  // Trusted-source bonus only applies when nothing was flagged; it must never mask a flag.
  if (flags.length === 0) {
    trustScore += Math.min(recognizedCount, 3) * 5;
  }
  trustScore = Math.max(0, Math.min(100, trustScore));

  return { citations, disclaimers, flags, trustScore };
}
