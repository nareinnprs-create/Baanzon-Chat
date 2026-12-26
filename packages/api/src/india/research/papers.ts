/**
 * E1: Literature Review Matrix + Reference Manager.
 * Pure deterministic logic: paper normalisation, matrix summarisation,
 * BibTeX/RIS import-export and citation formatting (APA/MLA/IEEE/Chicago/Vancouver).
 */

export type CitationStyle = 'apa' | 'mla' | 'ieee' | 'chicago' | 'vancouver';

export interface PaperInput {
  title?: unknown;
  authors?: unknown;
  year?: unknown;
  journal?: unknown;
  venue?: unknown;
  doi?: unknown;
  url?: unknown;
  abstract?: unknown;
  tags?: unknown;
  status?: unknown;
  rating?: unknown;
  notes?: unknown;
  themes?: unknown;
  methodology?: unknown;
  findings?: unknown;
  limitations?: unknown;
}

export interface Paper {
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  venue: string;
  doi: string;
  url: string;
  abstract: string;
  tags: string[];
  status: string;
  rating: number | null;
  notes: string;
  themes: string[];
  methodology: string;
  findings: string;
  limitations: string;
}

export interface StoredPaper extends Paper {
  id: string;
  createdAt?: string;
  updatedAt?: string;
}

const PAPER_STATUSES = ['to_read', 'reading', 'read', 'cited', 'excluded'];
const CITATION_STYLES: CitationStyle[] = ['apa', 'mla', 'ieee', 'chicago', 'vancouver'];

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(asString).filter(Boolean);
  }
  const text = asString(value);
  if (!text) {
    return [];
  }
  return text
    .split(/[;,|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function toAuthors(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(asString).filter(Boolean);
  }
  const text = asString(value);
  if (!text) {
    return [];
  }
  return text
    .split(/\s+(?:and|&)\s+|;/i)
    .map((item) => item.trim())
    .filter(Boolean);
}

function toYear(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const year = Math.trunc(value);
    return year >= 1000 && year <= 2200 ? year : null;
  }
  const match = asString(value).match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function toRating(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(asString(value));
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(5, Math.max(0, Math.round(num * 2) / 2));
}

export function normalizePaper(input: PaperInput): Paper {
  const statusRaw = asString(input.status).toLowerCase().replace(/\s+/g, '_');
  const status = PAPER_STATUSES.includes(statusRaw) ? statusRaw : 'to_read';
  const tags = Array.from(new Set(toStringList(input.tags)));
  const themes = Array.from(new Set(toStringList(input.themes)));
  return {
    title: asString(input.title),
    authors: toAuthors(input.authors),
    year: toYear(input.year),
    journal: asString(input.journal),
    venue: asString(input.venue),
    doi: asString(input.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''),
    url: asString(input.url),
    abstract: asString(input.abstract),
    tags,
    status,
    rating: toRating(input.rating),
    notes: asString(input.notes),
    themes,
    methodology: asString(input.methodology),
    findings: asString(input.findings),
    limitations: asString(input.limitations),
  };
}

export function normalizePaperPatch(existing: Paper, patch: PaperInput): Paper {
  const merged: PaperInput = { ...existing };
  for (const key of Object.keys(patch) as Array<keyof PaperInput>) {
    if (patch[key] !== undefined) {
      merged[key] = patch[key];
    }
  }
  return normalizePaper(merged);
}

/* ------------------------------------------------------------------ */
/* Literature matrix                                                    */
/* ------------------------------------------------------------------ */

export interface MatrixTheme {
  theme: string;
  count: number;
  papers: Array<{ id: string; title: string; authors: string[]; year: number | null }>;
  methodologies: string[];
  findings: string[];
  limitations: string[];
}

export interface LiteratureMatrix {
  totalPapers: number;
  themes: MatrixTheme[];
  methodology: Array<{ name: string; count: number; paperIds: string[] }>;
  findings: Array<{ paperId: string; title: string; finding: string }>;
  limitations: Array<{ paperId: string; title: string; limitation: string }>;
  gaps: string[];
  coverage: {
    withAbstract: number;
    withFindings: number;
    withLimitations: number;
    withMethodology: number;
    yearRange: [number, number] | null;
  };
}

export function buildLiteratureMatrix(papers: StoredPaper[]): LiteratureMatrix {
  const list = Array.isArray(papers) ? papers : [];
  const themeMap = new Map<string, MatrixTheme>();
  const methodologyMap = new Map<string, string[]>();
  const findings: LiteratureMatrix['findings'] = [];
  const limitations: LiteratureMatrix['limitations'] = [];
  const years: number[] = [];

  let withAbstract = 0;
  let withFindings = 0;
  let withLimitations = 0;
  let withMethodology = 0;

  for (const paper of list) {
    const title = paper.title || 'Untitled';
    const paperThemes = paper.themes.length > 0 ? paper.themes : paper.tags;
    const themes = paperThemes.length > 0 ? paperThemes : ['Uncategorized'];
    if (paper.year != null) {
      years.push(paper.year);
    }
    if (paper.abstract) {
      withAbstract += 1;
    }
    if (paper.findings) {
      withFindings += 1;
      findings.push({ paperId: paper.id, title, finding: paper.findings });
    }
    if (paper.limitations) {
      withLimitations += 1;
      limitations.push({ paperId: paper.id, title, limitation: paper.limitations });
    }
    if (paper.methodology) {
      withMethodology += 1;
      const key = paper.methodology;
      const ids = methodologyMap.get(key) ?? [];
      ids.push(paper.id);
      methodologyMap.set(key, ids);
    }

    for (const theme of themes) {
      const entry =
        themeMap.get(theme) ??
        ({
          theme,
          count: 0,
          papers: [],
          methodologies: [],
          findings: [],
          limitations: [],
        } satisfies MatrixTheme);
      entry.count += 1;
      entry.papers.push({
        id: paper.id,
        title,
        authors: paper.authors,
        year: paper.year,
      });
      if (paper.methodology && !entry.methodologies.includes(paper.methodology)) {
        entry.methodologies.push(paper.methodology);
      }
      if (paper.findings) {
        entry.findings.push(paper.findings);
      }
      if (paper.limitations) {
        entry.limitations.push(paper.limitations);
      }
      themeMap.set(theme, entry);
    }
  }

  const themes = Array.from(themeMap.values()).sort(
    (a, b) => b.count - a.count || a.theme.localeCompare(b.theme),
  );
  const methodology = Array.from(methodologyMap.entries())
    .map(([name, paperIds]) => ({ name, count: paperIds.length, paperIds }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const gaps: string[] = [];
  const sparseThemes = themes.filter(
    (theme) => theme.theme !== 'Uncategorized' && theme.count === 1,
  );
  if (sparseThemes.length > 0) {
    gaps.push(
      `Sparse evidence (single paper) for theme(s): ${sparseThemes
        .map((theme) => theme.theme)
        .join(', ')}.`,
    );
  }
  if (list.length > 0 && withFindings < list.length) {
    gaps.push(
      `${list.length - withFindings} paper(s) have no recorded findings yet: ${list
        .filter((paper) => !paper.findings)
        .map((paper) => paper.title || 'Untitled')
        .join('; ')}.`,
    );
  }
  if (list.length > 0 && withLimitations < list.length) {
    gaps.push(
      `${list.length - withLimitations} paper(s) have no recorded limitations yet: ${list
        .filter((paper) => !paper.limitations)
        .map((paper) => paper.title || 'Untitled')
        .join('; ')}.`,
    );
  }
  const uniqueLimitations = Array.from(
    new Set(limitations.map((item) => item.limitation.trim()).filter(Boolean)),
  );
  for (const limitation of uniqueLimitations) {
    gaps.push(`Open gap from stated limitation: ${limitation}`);
  }
  if (list.length === 0) {
    gaps.push('No papers in the library yet. Add or import references to build the matrix.');
  }

  return {
    totalPapers: list.length,
    themes,
    methodology,
    findings,
    limitations,
    gaps,
    coverage: {
      withAbstract,
      withFindings,
      withLimitations,
      withMethodology,
      yearRange: years.length > 0 ? [Math.min(...years), Math.max(...years)] : null,
    },
  };
}

/* ------------------------------------------------------------------ */
/* BibTeX / RIS parsing and export                                      */
/* ------------------------------------------------------------------ */

function readBalanced(source: string, start: number, open: string, close: string): number {
  let depth = 0;
  let inQuotes = false;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"' && source[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) {
      continue;
    }
    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && text[i - 1] !== '\\') {
      inQuotes = !inQuotes;
    }
    if (!inQuotes) {
      if (char === '{') {
        depth += 1;
      } else if (char === '}') {
        depth = Math.max(0, depth - 1);
      }
    }
    if (char === separator && depth === 0 && !inQuotes) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) {
    parts.push(current);
  }
  return parts;
}

function cleanBibValue(value: string): string {
  let out = value.trim();
  if ((out.startsWith('{') && out.endsWith('}')) || (out.startsWith('"') && out.endsWith('"'))) {
    out = out.slice(1, -1);
  }
  return out
    .replace(/[{}]/g, '')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBibTeX(content: string): Paper[] {
  const source = asString(content);
  const papers: Paper[] = [];
  let index = 0;
  while (index < source.length) {
    const at = source.indexOf('@', index);
    if (at === -1) {
      break;
    }
    const header = source.slice(at + 1).match(/^([A-Za-z]+)\s*([{(])/);
    if (!header) {
      index = at + 1;
      continue;
    }
    const open = header[2];
    const close = open === '{' ? '}' : ')';
    const bodyStart = at + 1 + header[0].length;
    const bodyEnd = readBalanced(source, bodyStart - 1, open, close);
    if (bodyEnd === -1) {
      break;
    }
    const body = source.slice(bodyStart, bodyEnd);
    index = bodyEnd + 1;
    const fields = splitTopLevel(body, ',');
    const key = fields.shift()?.trim() ?? '';
    const raw: Record<string, string> = {};
    for (const field of fields) {
      const eq = field.indexOf('=');
      if (eq === -1) {
        continue;
      }
      const name = field.slice(0, eq).trim().toLowerCase();
      const value = cleanBibValue(field.slice(eq + 1));
      if (name) {
        raw[name] = value;
      }
    }
    const title = raw.title || key;
    if (!title) {
      continue;
    }
    papers.push(
      normalizePaper({
        title,
        authors: raw.author,
        year: raw.year || raw.date,
        journal: raw.journal,
        venue: raw.journal || raw.booktitle || raw.publisher || raw.howpublished || raw.school,
        doi: raw.doi,
        url: raw.url,
        abstract: raw.abstract,
        tags: raw.keywords || raw.tags,
        notes: raw.note || raw.notes,
      }),
    );
  }
  return papers;
}

function escapeBib(value: string): string {
  return value.replace(/[{}]/g, '').trim();
}

function bibKey(paper: Paper, index: number): string {
  const firstAuthor = paper.authors[0] ?? 'anon';
  const family = parseAuthor(firstAuthor).family.replace(/[^A-Za-z0-9]/g, '') || 'anon';
  const word = (paper.title.match(/[A-Za-z0-9]+/g) ?? []).find(
    (token) => token.length > 3 && !/^(the|and|for|with|from|into|over)$/i.test(token),
  );
  return `${family.toLowerCase()}${paper.year ?? 'nd'}${(word ?? 'paper').toLowerCase()}${index > 0 ? index : ''}`;
}

export function toBibTeX(papers: Paper[]): string {
  return (papers ?? [])
    .map((paper, i) => {
      const type = paper.journal ? 'article' : 'misc';
      const lines = [`@${type}{${bibKey(paper, i)},`];
      if (paper.title) {
        lines.push(`  title = {${escapeBib(paper.title)}},`);
      }
      if (paper.authors.length > 0) {
        lines.push(`  author = {${paper.authors.map(escapeBib).join(' and ')}},`);
      }
      if (paper.year != null) {
        lines.push(`  year = {${paper.year}},`);
      }
      if (paper.journal) {
        lines.push(`  journal = {${escapeBib(paper.journal)}},`);
      } else if (paper.venue) {
        lines.push(`  howpublished = {${escapeBib(paper.venue)}},`);
      }
      if (paper.doi) {
        lines.push(`  doi = {${escapeBib(paper.doi)}},`);
      }
      if (paper.url) {
        lines.push(`  url = {${escapeBib(paper.url)}},`);
      }
      if (paper.abstract) {
        lines.push(`  abstract = {${escapeBib(paper.abstract)}},`);
      }
      if (paper.tags.length > 0) {
        lines.push(`  keywords = {${paper.tags.map(escapeBib).join(', ')}},`);
      }
      if (paper.notes) {
        lines.push(`  note = {${escapeBib(paper.notes)}},`);
      }
      lines.push('}');
      return lines.join('\n');
    })
    .join('\n\n');
}

export function parseRIS(content: string): Paper[] {
  const source = asString(content);
  const papers: Paper[] = [];
  let fields: Record<string, string[]> = {};
  let lastTag = '';
  const push = () => {
    if (Object.keys(fields).length === 0) {
      return;
    }
    const first = (tag: string) => fields[tag]?.[0] ?? '';
    const paper = normalizePaper({
      title: first('TI') || first('T1') || first('CT'),
      authors: [...(fields.AU ?? []), ...(fields.A1 ?? [])],
      year: first('PY') || first('Y1') || first('DA'),
      journal: first('JO') || first('JF') || first('T2'),
      venue: first('JO') || first('JF') || first('T2') || first('PB'),
      doi: first('DO'),
      url: first('UR'),
      abstract: first('AB') || first('N2'),
      tags: fields.KW ?? [],
      notes: fields.N1?.join(' ') ?? '',
    });
    if (paper.title) {
      papers.push(paper);
    }
    fields = {};
    lastTag = '';
  };

  for (const rawLine of source.split(/\r?\n/)) {
    if (/^\s{2,}\S/.test(rawLine) && lastTag) {
      const list = fields[lastTag];
      if (list && list.length > 0) {
        list[list.length - 1] = `${list[list.length - 1]} ${rawLine.trim()}`.trim();
      }
      continue;
    }
    const match = rawLine.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (!match) {
      continue;
    }
    const tag = match[1];
    const value = match[2].trim();
    if (tag === 'ER') {
      push();
      continue;
    }
    lastTag = tag;
    if (tag === 'TY') {
      fields = { TY: [value] };
      continue;
    }
    fields[tag] = fields[tag] ?? [];
    if (value) {
      fields[tag].push(value);
    }
  }
  push();
  return papers;
}

export function toRIS(papers: Paper[]): string {
  return (papers ?? [])
    .map((paper) => {
      const lines: string[] = [];
      const type = paper.journal ? 'JOUR' : paper.venue ? 'CONF' : 'GEN';
      lines.push(`TY  - ${type}`);
      for (const author of paper.authors) {
        lines.push(`AU  - ${author}`);
      }
      if (paper.title) {
        lines.push(`TI  - ${paper.title}`);
      }
      if (paper.year != null) {
        lines.push(`PY  - ${paper.year}`);
      }
      if (paper.journal) {
        lines.push(`JO  - ${paper.journal}`);
      } else if (paper.venue) {
        lines.push(`T2  - ${paper.venue}`);
      }
      if (paper.doi) {
        lines.push(`DO  - ${paper.doi}`);
      }
      if (paper.url) {
        lines.push(`UR  - ${paper.url}`);
      }
      if (paper.abstract) {
        lines.push(`AB  - ${paper.abstract}`);
      }
      for (const tag of paper.tags) {
        lines.push(`KW  - ${tag}`);
      }
      if (paper.notes) {
        lines.push(`N1  - ${paper.notes}`);
      }
      lines.push('ER  -');
      return lines.join('\n');
    })
    .join('\n\n');
}

export function parseImport(format: string, content: string): Paper[] {
  const normalized = asString(format).toLowerCase();
  if (normalized === 'bibtex' || normalized === 'bib') {
    return parseBibTeX(content);
  }
  if (normalized === 'ris') {
    return parseRIS(content);
  }
  throw new Error(`Unsupported import format: ${format}. Use 'bibtex' or 'ris'.`);
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_COLUMNS = [
  'id',
  'title',
  'authors',
  'year',
  'journal',
  'venue',
  'doi',
  'url',
  'status',
  'rating',
  'tags',
  'themes',
  'methodology',
  'findings',
  'limitations',
  'notes',
] as const;

/** Exports the literature review matrix (one row per paper) as RFC 4180 CSV. */
export function toLiteratureMatrixCsv(papers: Paper[]): string {
  const rows = (papers ?? []).map((paper, index) => {
    const stored = paper as Partial<StoredPaper>;
    const cells: Record<(typeof CSV_COLUMNS)[number], unknown> = {
      id: stored.id ?? `p${index + 1}`,
      title: paper.title,
      authors: paper.authors.join('; '),
      year: paper.year ?? '',
      journal: paper.journal,
      venue: paper.venue,
      doi: paper.doi,
      url: paper.url,
      status: paper.status,
      rating: paper.rating ?? '',
      tags: paper.tags.join('; '),
      themes: paper.themes.join('; '),
      methodology: paper.methodology,
      findings: paper.findings,
      limitations: paper.limitations,
      notes: paper.notes,
    };
    return CSV_COLUMNS.map((column) => csvCell(cells[column])).join(',');
  });
  return [CSV_COLUMNS.join(','), ...rows].join('\r\n');
}

export function exportPapers(format: string, papers: Paper[]): string {
  const normalized = asString(format).toLowerCase() || 'bibtex';
  if (normalized === 'bibtex' || normalized === 'bib') {
    return toBibTeX(papers);
  }
  if (normalized === 'ris') {
    return toRIS(papers);
  }
  if (normalized === 'csv') {
    return toLiteratureMatrixCsv(papers);
  }
  throw new Error(`Unsupported export format: ${format}. Use 'bibtex', 'ris' or 'csv'.`);
}

/* ------------------------------------------------------------------ */
/* Citation formatting                                                  */
/* ------------------------------------------------------------------ */

export interface ParsedAuthor {
  family: string;
  given: string;
}

export function parseAuthor(name: string): ParsedAuthor {
  const clean = asString(name).replace(/\s+/g, ' ');
  if (!clean) {
    return { family: '', given: '' };
  }
  if (clean.includes(',')) {
    const [family, ...rest] = clean.split(',');
    return { family: family.trim(), given: rest.join(' ').trim() };
  }
  const tokens = clean.split(' ');
  if (tokens.length === 1) {
    return { family: tokens[0], given: '' };
  }
  return { family: tokens[tokens.length - 1], given: tokens.slice(0, -1).join(' ') };
}

function initials(given: string): string {
  if (!given) {
    return '';
  }
  return given
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((token) => `${token[0].toUpperCase()}.`)
    .join(' ');
}

function compactInitials(given: string): string {
  return initials(given).replace(/\.\s*/g, '');
}

function authorApa(name: string): string {
  const { family, given } = parseAuthor(name);
  const init = initials(given);
  return init ? `${family}, ${init}` : family;
}

function authorMla(name: string): string {
  const { family, given } = parseAuthor(name);
  return given ? `${family}, ${given}` : family;
}

function authorChicago(name: string): string {
  const { family, given } = parseAuthor(name);
  return given ? `${family}, ${given}` : family;
}

function authorIeee(name: string): string {
  const { family, given } = parseAuthor(name);
  const init = initials(given);
  return init ? `${init} ${family}` : family;
}

function joinWithAmp(items: string[], separator: string, amp: string): string {
  if (items.length === 0) {
    return '';
  }
  if (items.length === 1) {
    return items[0];
  }
  return `${items.slice(0, -1).join(separator)}${amp}${items[items.length - 1]}`;
}

function doiLink(doi: string): string {
  if (!doi) {
    return '';
  }
  if (/^https?:\/\//i.test(doi)) {
    return doi;
  }
  return `https://doi.org/${doi}`;
}

function ensurePeriod(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function formatCitation(paper: PaperInput, style: string = 'apa'): string {
  const p = normalizePaper(paper);
  const normalizedStyle = (asString(style).toLowerCase() || 'apa') as CitationStyle;
  if (!CITATION_STYLES.includes(normalizedStyle)) {
    throw new Error(
      `Unsupported citation style: ${style}. Use one of ${CITATION_STYLES.join(', ')}.`,
    );
  }
  const year = p.year != null ? String(p.year) : 'n.d.';
  const title = ensurePeriod(p.title || 'Untitled');
  const container = p.journal || p.venue;
  const link = doiLink(p.doi) || p.url;

  if (normalizedStyle === 'apa') {
    const authors =
      p.authors.length > 0 ? `${joinWithAmp(p.authors.map(authorApa), ', ', ', & ')} ` : '';
    const parts = [`${authors}(${year}).`, title];
    if (container) {
      parts.push(`${ensurePeriod(container)}`);
    }
    if (link) {
      parts.push(link);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  if (normalizedStyle === 'mla') {
    const authors =
      p.authors.length === 0
        ? ''
        : p.authors.length === 1
          ? `${authorMla(p.authors[0])}. `
          : p.authors.length === 2
            ? `${authorMla(p.authors[0])}, and ${p.authors[1]}. `
            : `${authorMla(p.authors[0])}, et al. `;
    const source = container ? `${container}, ` : '';
    const tail = link ? ` ${link}.` : '';
    return `${authors}"${title}" ${source}${year}.${tail}`.replace(/\s+/g, ' ').trim();
  }

  if (normalizedStyle === 'ieee') {
    const authors =
      p.authors.length > 0 ? `${joinWithAmp(p.authors.map(authorIeee), ', ', ', and ')} ` : '';
    const source = container ? `${container}, ` : '';
    const doi = p.doi ? ` doi: ${p.doi}.` : link ? ` ${link}.` : '';
    return `${authors}"${title.replace(/\.$/, '')}," ${source}${year}.${doi}`
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (normalizedStyle === 'chicago') {
    const authors =
      p.authors.length === 0
        ? ''
        : p.authors.length === 1
          ? `${authorChicago(p.authors[0])}. `
          : `${authorChicago(p.authors[0])}, and ${joinWithAmp(
              p.authors.slice(1).map((name) => {
                const parsed = parseAuthor(name);
                return parsed.given ? `${parsed.given} ${parsed.family}` : parsed.family;
              }),
              ', ',
              ', and ',
            )}. `;
    const source = container ? `${container} ` : '';
    const tail = link ? ` ${link}.` : '';
    return `${authors}"${title}" ${source}(${year}).${tail}`.replace(/\s+/g, ' ').trim();
  }

  // vancouver
  const vancouverAuthors = p.authors.slice(0, 6).map((name) => {
    const { family, given } = parseAuthor(name);
    const init = compactInitials(given);
    return init ? `${family} ${init}` : family;
  });
  let authors = vancouverAuthors.length > 0 ? `${vancouverAuthors.join(', ')}. ` : '';
  if (p.authors.length > 6) {
    authors = `${vancouverAuthors.join(', ')}, et al. `;
  }
  const source = container ? `${container}. ` : '';
  const linkPart = link ? ` ${link}.` : '';
  return `${authors}${title} ${source}${year}.${linkPart}`.replace(/\s+/g, ' ').trim();
}

export function formatBibliography(papers: PaperInput[], style: string = 'apa'): string[] {
  return (papers ?? [])
    .map((paper) => formatCitation(paper, style))
    .sort((a, b) => a.localeCompare(b));
}

export { PAPER_STATUSES, CITATION_STYLES };
