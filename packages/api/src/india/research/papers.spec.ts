import {
  buildLiteratureMatrix,
  exportPapers,
  formatBibliography,
  formatCitation,
  normalizePaper,
  normalizePaperPatch,
  parseBibTeX,
  parseImport,
  parseRIS,
  toBibTeX,
  toLiteratureMatrixCsv,
  toRIS,
  type StoredPaper,
} from './papers';

const samplePaper = (overrides: Partial<StoredPaper> = {}): StoredPaper => ({
  ...normalizePaper({
    title: 'Digital payments in rural India',
    authors: ['Asha Rao', 'Vikram Singh'],
    year: 2022,
    journal: 'Journal of Indian Economics',
    doi: '10.1000/jie.2022.1',
    tags: ['fintech', 'rural'],
    themes: ['Financial inclusion'],
    methodology: 'Survey',
    findings: 'UPI adoption grew with local-language onboarding.',
    limitations: 'Sample limited to two districts.',
  }),
  id: 'p1',
  ...overrides,
});

describe('papers normalisation', () => {
  it('normalises fields, authors, status, rating and DOI', () => {
    const paper = normalizePaper({
      title: '  Test Paper ',
      authors: 'Asha Rao and Vikram Singh; Neha Patel',
      year: '2021',
      doi: 'https://doi.org/10.1234/abc',
      tags: 'ai, fintech, ai',
      status: 'In Progress',
      rating: 7,
      themes: ['AI'],
    });
    expect(paper.title).toBe('Test Paper');
    expect(paper.authors).toEqual(['Asha Rao', 'Vikram Singh', 'Neha Patel']);
    expect(paper.year).toBe(2021);
    expect(paper.doi).toBe('10.1234/abc');
    expect(paper.tags).toEqual(['ai', 'fintech']);
    expect(paper.status).toBe('to_read');
    expect(paper.rating).toBe(5);
    expect(paper.themes).toEqual(['AI']);
  });

  it('merges patches without dropping existing fields', () => {
    const current = normalizePaper({ title: 'Old', authors: ['A B'], year: 2020, tags: ['x'] });
    const next = normalizePaperPatch(current, { title: 'New', rating: 4.5 });
    expect(next.title).toBe('New');
    expect(next.authors).toEqual(['A B']);
    expect(next.year).toBe(2020);
    expect(next.rating).toBe(4.5);
  });
});

describe('literature matrix', () => {
  it('groups themes, methodology, findings, limitations and gaps', () => {
    const papers: StoredPaper[] = [
      samplePaper(),
      samplePaper({
        id: 'p2',
        title: 'Urban fintech apps',
        themes: ['Financial inclusion', 'UX'],
        methodology: 'Survey',
        findings: '',
        limitations: '',
        year: 2024,
      }),
      samplePaper({
        id: 'p3',
        title: 'AI underwriting',
        themes: [],
        tags: ['credit'],
        methodology: 'Experiment',
        findings: 'Default prediction improved.',
        limitations: 'Small dataset.',
      }),
    ];
    const matrix = buildLiteratureMatrix(papers);
    expect(matrix.totalPapers).toBe(3);
    expect(matrix.themes[0]).toMatchObject({ theme: 'Financial inclusion', count: 2 });
    expect(matrix.themes.map((t) => t.theme)).toContain('credit');
    expect(matrix.methodology).toEqual([
      { name: 'Survey', count: 2, paperIds: ['p1', 'p2'] },
      { name: 'Experiment', count: 1, paperIds: ['p3'] },
    ]);
    expect(matrix.findings).toHaveLength(2);
    expect(matrix.limitations).toHaveLength(2);
    expect(matrix.coverage).toMatchObject({
      withAbstract: 0,
      withFindings: 2,
      withLimitations: 2,
      withMethodology: 3,
      yearRange: [2022, 2024],
    });
    expect(matrix.gaps.some((gap) => gap.includes('Sparse evidence'))).toBe(true);
    expect(matrix.gaps.some((gap) => gap.includes('no recorded findings'))).toBe(true);
    expect(matrix.gaps.some((gap) => gap.includes('Sample limited to two districts'))).toBe(true);
  });

  it('handles an empty library', () => {
    const matrix = buildLiteratureMatrix([]);
    expect(matrix.totalPapers).toBe(0);
    expect(matrix.coverage.yearRange).toBeNull();
    expect(matrix.gaps[0]).toContain('No papers');
  });

  it('exports the literature matrix as escaped CSV', () => {
    const papers: StoredPaper[] = [
      samplePaper(),
      samplePaper({
        id: 'p2',
        title: 'Payments, "trust" and\nrural users',
        authors: ['Neha Patel'],
        findings: 'Adoption rose 12%.',
      }),
    ];
    const csv = toLiteratureMatrixCsv(papers);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'id,title,authors,year,journal,venue,doi,url,status,rating,tags,themes,methodology,findings,limitations,notes',
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('p1,Digital payments in rural India,Asha Rao; Vikram Singh,2022');
    expect(lines[1]).toContain('UPI adoption grew with local-language onboarding.');
    expect(csv).toContain('"Payments, ""trust"" and\nrural users"');
    expect(exportPapers('csv', papers)).toBe(csv);
    expect(() => exportPapers('xml', papers)).toThrow(/Unsupported export format/);
  });
});

describe('BibTeX and RIS', () => {
  it('parses BibTeX with nested braces and exports back', () => {
    const bib = `@article{rao2022,
      title = {Digital payments in {R}ural India},
      author = {Rao, Asha and Singh, Vikram},
      year = {2022},
      journal = {Journal of Indian Economics},
      doi = {10.1000/jie.2022.1},
      keywords = {fintech, rural}
    }
    @misc{patel2023,
      title = "A {UPI} study",
      author = "Patel, Neha",
      year = 2023,
      howpublished = {Working paper}
    }`;
    const parsed = parseBibTeX(bib);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      title: 'Digital payments in Rural India',
      authors: ['Rao, Asha', 'Singh, Vikram'],
      year: 2022,
      journal: 'Journal of Indian Economics',
      tags: ['fintech', 'rural'],
    });
    expect(parsed[1].venue).toBe('Working paper');

    const exported = toBibTeX(parsed);
    expect(exported).toContain('@article{');
    expect(exported).toContain('author = {Rao, Asha and Singh, Vikram}');
    const reparsed = parseBibTeX(exported);
    expect(reparsed).toHaveLength(2);
    expect(reparsed[0].title).toBe('Digital payments in Rural India');
  });

  it('parses and exports RIS', () => {
    const ris = `TY  - JOUR
AU  - Rao, Asha
AU  - Singh, Vikram
TI  - Digital payments in rural India
PY  - 2022
JO  - Journal of Indian Economics
DO  - 10.1000/jie.2022.1
KW  - fintech
AB  - First line
      second line
ER  -

TY  - CONF
TI  - AI underwriting
AU  - Patel, Neha
PY  - 2024
T2  - Proceedings of FinTech India
ER  -`;
    const parsed = parseRIS(ris);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      title: 'Digital payments in rural India',
      authors: ['Rao, Asha', 'Singh, Vikram'],
      year: 2022,
      journal: 'Journal of Indian Economics',
      abstract: 'First line second line',
      tags: ['fintech'],
    });
    expect(parsed[1].venue).toBe('Proceedings of FinTech India');

    const exported = toRIS(parsed);
    expect(exported).toContain('TY  - JOUR');
    expect(exported).toContain('ER  -');
    expect(parseRIS(exported)).toHaveLength(2);
  });

  it('routes import/export formats and rejects unsupported ones', () => {
    expect(parseImport('bibtex', '@misc{k, title={T}}')).toHaveLength(1);
    expect(parseImport('ris', 'TY  - GEN\nTI  - T\nER  -')).toHaveLength(1);
    expect(() => parseImport('csv', '')).toThrow('Unsupported import format');
    expect(exportPapers('ris', [normalizePaper({ title: 'T' })])).toContain('TY  - GEN');
    expect(() => exportPapers('json', [])).toThrow('Unsupported export format');
  });
});

describe('citation formatting', () => {
  const paper = {
    title: 'Digital payments in rural India',
    authors: ['Asha Rao', 'Vikram Singh'],
    year: 2022,
    journal: 'Journal of Indian Economics',
    doi: '10.1000/jie.2022.1',
  };

  it('formats APA, MLA, IEEE, Chicago and Vancouver', () => {
    const apa = formatCitation(paper, 'apa');
    expect(apa).toBe(
      'Rao, A., & Singh, V. (2022). Digital payments in rural India. Journal of Indian Economics. https://doi.org/10.1000/jie.2022.1',
    );

    const mla = formatCitation(paper, 'mla');
    expect(mla).toContain('Rao, Asha, and Vikram Singh.');
    expect(mla).toContain('"Digital payments in rural India."');
    expect(mla).toContain('Journal of Indian Economics, 2022.');

    const ieee = formatCitation(paper, 'ieee');
    expect(ieee).toContain('A. Rao, and V. Singh');
    expect(ieee).toContain('"Digital payments in rural India,"');
    expect(ieee).toContain('doi: 10.1000/jie.2022.1');

    const chicago = formatCitation(paper, 'chicago');
    expect(chicago).toContain('Rao, Asha, and Vikram Singh.');
    expect(chicago).toContain('(2022).');

    const vancouver = formatCitation(paper, 'vancouver');
    expect(vancouver).toContain('Rao A, Singh V.');
    expect(vancouver).toContain('Journal of Indian Economics. 2022.');
  });

  it('handles et al., missing year and unsupported style', () => {
    const mla = formatCitation(
      { title: 'T', authors: ['A One', 'B Two', 'C Three'], year: null },
      'mla',
    );
    expect(mla).toContain('One, A, et al.');
    expect(mla).toContain('n.d.');
    const vancouver = formatCitation(
      {
        title: 'T',
        authors: ['A One', 'B Two', 'C Three', 'D Four', 'E Five', 'F Six', 'G Seven'],
        year: 2020,
      },
      'vancouver',
    );
    expect(vancouver).toContain('et al.');
    expect(() => formatCitation(paper, 'harvard')).toThrow('Unsupported citation style');
    expect(formatBibliography([paper], 'apa')).toHaveLength(1);
  });
});
