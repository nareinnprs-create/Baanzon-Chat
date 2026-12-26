import {
  DEFAULT_TRUST_SETTINGS,
  countRedactions,
  normalizeTrustSettings,
  redactPII,
  verifyCitations,
} from './trust';

describe('India core trust', () => {
  it('defaults to privacy-safe settings', () => {
    expect(DEFAULT_TRUST_SETTINGS).toEqual({
      noTraining: true,
      piiRedaction: true,
      dataResidency: 'IN',
      auditLog: true,
    });
    expect(normalizeTrustSettings({})).toEqual(DEFAULT_TRUST_SETTINGS);
    expect(normalizeTrustSettings({ noTraining: false }, DEFAULT_TRUST_SETTINGS)).toEqual({
      ...DEFAULT_TRUST_SETTINGS,
      noTraining: false,
    });
    expect(normalizeTrustSettings({ dataResidency: 'global' }).dataResidency).toBe('GLOBAL');
    expect(() => normalizeTrustSettings({ auditLog: 'yes' })).toThrow(/boolean/);
    expect(() => normalizeTrustSettings({ dataResidency: 'US' })).toThrow(/IN or GLOBAL/);
  });

  it('redacts Aadhaar, PAN, phone and email without leaking values', () => {
    const input =
      'Aadhaar 1234 5678 9012, PAN ABCDE1234F, phone +91 9876543210, email ravi@example.com';
    const result = redactPII(input);
    expect(result.redactions).toEqual({ aadhaar: 1, pan: 1, phone: 1, email: 1 });
    expect(countRedactions(result.redactions)).toBe(4);
    expect(result.text).toContain('[AADHAAR_REDACTED]');
    expect(result.text).toContain('[PAN_REDACTED]');
    expect(result.text).toContain('[PHONE_REDACTED]');
    expect(result.text).toContain('[EMAIL_REDACTED]');
    expect(result.text).not.toContain('1234 5678 9012');
    expect(result.text).not.toContain('ABCDE1234F');
    expect(result.text).not.toContain('9876543210');
    expect(result.text).not.toContain('ravi@example.com');
  });

  it('recognizes Indian authorities, adds disclaimers and scores citations', () => {
    const result = verifyCitations({
      text: 'According to ICMR and WHO guidance, this medicine schedule is safe for adults.',
    });
    expect(result.citations.map((citation) => citation.source)).toEqual(
      expect.arrayContaining(['ICMR', 'WHO']),
    );
    expect(result.citations.every((citation) => citation.trusted)).toBe(true);
    expect(result.flags).toEqual([]);
    expect(result.disclaimers.some((line) => /Not medical advice/.test(line))).toBe(true);
    expect(result.trustScore).toBe(100);
  });

  it('flags absolute claims and unsupported health claims', () => {
    const result = verifyCitations({
      text: 'This miracle cure 100% guaranteed cures cancer without any doctor.',
    });
    expect(result.flags.some((flag) => flag.startsWith('absolute_claim'))).toBe(true);
    expect(
      result.flags.some((flag) => flag.startsWith('medical_claim_without_trusted_source')),
    ).toBe(true);
    expect(result.disclaimers.some((line) => /Not medical advice/.test(line))).toBe(true);
    expect(result.trustScore).toBeLessThan(100);
    expect(result.trustScore).toBeGreaterThanOrEqual(0);
  });

  it('validates supplied sources and flags unsourced numbers and tax topics', () => {
    const withTrusted = verifyCitations({
      text: 'The GST rate on this invoice is 18%.',
      sources: ['https://www.gst.gov.in/notifications', 'Some random blog'],
    });
    expect(withTrusted.citations.some((c) => c.source.includes('gst.gov.in') && c.trusted)).toBe(
      true,
    );
    expect(withTrusted.citations.some((c) => c.source === 'Some random blog' && !c.trusted)).toBe(
      true,
    );
    expect(withTrusted.flags.some((flag) => flag.startsWith('unrecognized_sources'))).toBe(false);
    expect(withTrusted.disclaimers.some((line) => /Not tax or legal advice/.test(line))).toBe(true);

    const unsourced = verifyCitations({ text: 'Revenue grew 42% according to Global Insights.' });
    expect(unsourced.flags.some((flag) => flag.startsWith('unsourced_claims'))).toBe(true);
    expect(unsourced.flags.some((flag) => flag.startsWith('unrecognized_source'))).toBe(true);

    const none = verifyCitations({
      text: 'See this note.',
      sources: ['Unverified Blog'],
    });
    expect(none.flags.some((flag) => flag.startsWith('unrecognized_sources'))).toBe(true);
  });

  it('handles DOI text, DOI URLs, DOI sources and DOI objects without double counting', () => {
    const fromText = verifyCitations({
      text: 'See doi:10.1000/jie.2022.1 and https://doi.org/10.1000/jie.2022.1.',
    });
    const doiCitations = fromText.citations.filter((citation) =>
      citation.source.includes('10.1000/jie.2022.1'),
    );
    expect(doiCitations).toHaveLength(1);
    expect(doiCitations[0]).toMatchObject({
      source: 'https://doi.org/10.1000/jie.2022.1',
      type: 'reference',
      recognized: true,
      trusted: true,
      category: 'research',
    });

    const fromSources = verifyCitations({
      text: 'The study reports a 12% improvement.',
      sources: [
        '10.1000/jie.2022.1',
        { doi: '10.1000/jie.2022.2' },
        'https://doi.org/10.1000/jie.2022.3',
      ],
    });
    expect(fromSources.citations.map((citation) => citation.source).sort()).toEqual([
      'https://doi.org/10.1000/jie.2022.1',
      'https://doi.org/10.1000/jie.2022.2',
      'https://doi.org/10.1000/jie.2022.3',
    ]);
    expect(fromSources.flags.some((flag) => flag.startsWith('unrecognized_sources'))).toBe(false);
  });

  it('recognizes valid ISBNs and flags invalid ISBN checksums', () => {
    const valid = verifyCitations({
      text: 'Reference book ISBN 978-0-306-40615-7 and ISBN 0-306-40615-2.',
    });
    expect(valid.citations.map((citation) => citation.source)).toEqual(
      expect.arrayContaining(['ISBN 9780306406157', 'ISBN 0306406152']),
    );
    expect(
      valid.citations.every(
        (citation) => citation.type === 'reference' && citation.recognized && !citation.trusted,
      ),
    ).toBe(true);
    expect(valid.flags.some((flag) => flag.startsWith('invalid_isbn'))).toBe(false);

    const invalid = verifyCitations({
      text: 'Reference book ISBN 978-0-306-40615-8.',
      sources: ['ISBN 0-306-40615-3'],
    });
    expect(invalid.citations.some((citation) => citation.source === 'ISBN 9780306406158')).toBe(
      true,
    );
    expect(invalid.citations.some((citation) => citation.source === 'ISBN 0306406153')).toBe(true);
    expect(invalid.flags.filter((flag) => flag.startsWith('invalid_isbn'))).toHaveLength(2);
    expect(invalid.flags.some((flag) => flag.startsWith('unrecognized_sources'))).toBe(true);

    const phone = verifyCitations({ text: 'Call 9876543210 for details.' });
    expect(phone.flags.some((flag) => flag.startsWith('invalid_isbn'))).toBe(false);
  });

  it('flags empty text and tolerates non-array sources', () => {
    const empty = verifyCitations({ text: '   ', sources: [] });
    expect(empty.citations).toEqual([]);
    expect(empty.flags).toEqual([expect.stringMatching(/^empty_text/)]);
    expect(empty.trustScore).toBe(85);

    const nonArray = verifyCitations({
      text: 'According to ICMR, this guideline applies.',
      sources: 'https://icmr.gov.in' as unknown as unknown[],
    });
    expect(nonArray.citations.some((citation) => citation.source === 'ICMR')).toBe(true);
    expect(nonArray.flags).toEqual([]);
  });

  it('finds trusted URLs embedded in supplied source strings', () => {
    const result = verifyCitations({
      text: 'GST rate is 18%.',
      sources: ['Notification https://www.gst.gov.in/notifications/rate'],
    });
    expect(result.citations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'https://www.gst.gov.in/notifications/rate',
          trusted: true,
          category: 'tax',
        }),
      ]),
    );
    expect(result.flags.some((flag) => flag.startsWith('unrecognized_sources'))).toBe(false);
  });

  it('never lets trusted sources mask flags in mixed claims or trust score', () => {
    const result = verifyCitations({
      text: 'According to ICMR, WHO and MoHFW, this medicine is 100% guaranteed and cures cancer.',
    });
    expect(result.citations.filter((citation) => citation.trusted).length).toBeGreaterThanOrEqual(
      3,
    );
    expect(result.flags.some((flag) => flag.startsWith('absolute_claim'))).toBe(true);
    expect(result.trustScore).toBeLessThanOrEqual(85);
    expect(result.trustScore).toBe(85);

    const clean = verifyCitations({
      text: 'According to ICMR, WHO and MoHFW, this medicine schedule is safe for adults.',
    });
    expect(clean.flags).toEqual([]);
    expect(clean.trustScore).toBe(100);
  });
});
