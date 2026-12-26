import {
  getMemoryApiErrorMessage,
  getMemoryMetadataEntries,
  parseMemoryMetadataDraft,
} from './memory';

describe('getMemoryApiErrorMessage', () => {
  it('preserves an actionable server error', () => {
    const error = Object.assign(new Error('Request failed'), {
      response: { data: { error: 'Value exceeds the configured character limit.' } },
    });

    expect(getMemoryApiErrorMessage(error, 'Error')).toBe(
      'Value exceeds the configured character limit.',
    );
  });

  it('falls back when the server does not provide an error', () => {
    expect(getMemoryApiErrorMessage(new Error('Request failed'), 'Error')).toBe('Error');
  });
});

describe('memory metadata helpers', () => {
  it('formats metadata entries for card display', () => {
    expect(getMemoryMetadataEntries(undefined)).toEqual([]);
    expect(getMemoryMetadataEntries(null)).toEqual([]);
    expect(
      getMemoryMetadataEntries({ tags: ['work'], source_note: 'call', count: 2, flag: true }),
    ).toEqual([
      ['tags', '["work"]'],
      ['source_note', 'call'],
      ['count', '2'],
      ['flag', 'true'],
    ]);
  });

  it('builds a metadata patch and omits blank fields', () => {
    expect(parseMemoryMetadataDraft({})).toEqual({ valid: true, patch: {} });
    expect(
      parseMemoryMetadataDraft({
        source: 'agent',
        confidence: '0.75',
        expiresInDays: '14',
        metadataText: '{"tags":["work"]}',
      }),
    ).toEqual({
      valid: true,
      patch: {
        source: 'agent',
        confidence: 0.75,
        expiresInDays: 14,
        metadata: { tags: ['work'] },
      },
    });
    expect(parseMemoryMetadataDraft({ clearExpiry: true, expiresInDays: '5' })).toEqual({
      valid: true,
      patch: { expiresInDays: null },
    });
  });

  it('emits explicit clears for blank fields when clearBlank is enabled', () => {
    expect(parseMemoryMetadataDraft({}, { clearBlank: true })).toEqual({
      valid: true,
      patch: { source: null, confidence: null, metadata: null },
    });
    expect(
      parseMemoryMetadataDraft(
        { source: '', confidence: '', expiresInDays: '', metadataText: '  ' },
        { clearBlank: true },
      ),
    ).toEqual({
      valid: true,
      patch: { source: null, confidence: null, metadata: null },
    });
    expect(
      parseMemoryMetadataDraft(
        { source: 'user', confidence: '0.5', metadataText: '{"tag":"x"}' },
        { clearBlank: true },
      ),
    ).toEqual({
      valid: true,
      patch: { source: 'user', confidence: 0.5, metadata: { tag: 'x' } },
    });
  });

  it('rejects invalid source, confidence, expiry and metadata text', () => {
    expect(parseMemoryMetadataDraft({ source: 'robot' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ confidence: '2' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ confidence: 'high' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ expiresInDays: '0' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ expiresInDays: '4000' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ metadataText: '{bad' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ metadataText: '[]' }).valid).toBe(false);
    expect(parseMemoryMetadataDraft({ metadataText: 'null' }).valid).toBe(false);
  });
});
