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
});
