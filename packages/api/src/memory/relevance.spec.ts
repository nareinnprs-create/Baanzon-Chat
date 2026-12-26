import {
  daysUntilExpiry,
  findExpiringMemories,
  isMemoryActive,
  normalizeMemoryMetadataInput,
  rankMemoriesForQuery,
  scoreMemoryRelevance,
} from './relevance';

const NOW = new Date('2026-12-26T12:00:00.000Z');

describe('memory relevance and expiry helpers', () => {
  it('treats absent, null or future expiry as active and past expiry as inactive', () => {
    expect(isMemoryActive({}, NOW)).toBe(true);
    expect(isMemoryActive({ expiresAt: null }, NOW)).toBe(true);
    expect(isMemoryActive({ expiresAt: '2026-12-27T00:00:00.000Z' }, NOW)).toBe(true);
    expect(isMemoryActive({ expiresAt: '2026-12-25T00:00:00.000Z' }, NOW)).toBe(false);
    expect(isMemoryActive({ expiresAt: 'not-a-date' }, NOW)).toBe(true);
  });

  it('reports whole days until expiry, null when unbounded', () => {
    expect(daysUntilExpiry({}, NOW)).toBeNull();
    expect(daysUntilExpiry({ expiresAt: new Date('2026-12-27T13:00:00.000Z') }, NOW)).toBe(2);
    expect(daysUntilExpiry({ expiresAt: new Date('2026-12-26T11:00:00.000Z') }, NOW)).toBe(0);
    expect(daysUntilExpiry({ expiresAt: new Date('2026-12-24T12:00:00.000Z') }, NOW)).toBe(-2);
  });

  it('scores key matches above value matches and ignores non-matches', () => {
    const keyHit = scoreMemoryRelevance(
      { key: 'favourite_food', value: 'masala dosa', updated_at: NOW },
      'food',
      NOW,
    );
    const valueHit = scoreMemoryRelevance(
      { key: 'preference', value: 'likes dosa', updated_at: NOW },
      'dosa',
      NOW,
    );
    const miss = scoreMemoryRelevance(
      { key: 'preference', value: 'likes tea', updated_at: NOW },
      'dosa',
      NOW,
    );
    expect(keyHit).toBeGreaterThan(valueHit);
    expect(valueHit).toBeGreaterThan(0);
    expect(miss).toBe(0);
    expect(scoreMemoryRelevance({ key: 'x', value: 'y' }, '   ', NOW)).toBe(0);
  });

  it('weights confidence, recency and near-expiry deterministically', () => {
    const base = { key: 'city', value: 'Pune', updated_at: NOW };
    const high = scoreMemoryRelevance({ ...base, confidence: 1 }, 'city', NOW);
    const low = scoreMemoryRelevance({ ...base, confidence: 0.2 }, 'city', NOW);
    expect(high).toBeGreaterThan(low);

    const fresh = scoreMemoryRelevance({ ...base, updated_at: NOW }, 'city', NOW);
    const stale = scoreMemoryRelevance(
      { ...base, updated_at: '2026-01-01T00:00:00.000Z' },
      'city',
      NOW,
    );
    expect(fresh).toBeGreaterThan(stale);

    const expiringSoon = scoreMemoryRelevance(
      { ...base, expiresAt: '2026-12-28T00:00:00.000Z' },
      'city',
      NOW,
    );
    const longLived = scoreMemoryRelevance(
      { ...base, expiresAt: '2027-06-01T00:00:00.000Z' },
      'city',
      NOW,
    );
    expect(longLived).toBeGreaterThan(expiringSoon);

    const expired = scoreMemoryRelevance(
      { ...base, expiresAt: '2026-12-01T00:00:00.000Z' },
      'city',
      NOW,
    );
    expect(expired).toBe(0);
  });

  it('ranks active matches by score then freshness then key', () => {
    const memories = [
      { key: 'old_city', value: 'Pune', updated_at: '2026-01-01T00:00:00.000Z' },
      { key: 'city', value: 'Pune', updated_at: '2026-12-20T00:00:00.000Z' },
      { key: 'city_note', value: 'Pune', updated_at: '2026-12-20T00:00:00.000Z' },
      { key: 'expired_city', value: 'Pune', expiresAt: '2026-12-01T00:00:00.000Z' },
      { key: 'drink', value: 'tea', updated_at: NOW },
    ];
    const ranked = rankMemoriesForQuery(memories, 'city', NOW);
    expect(ranked.map((m) => m.key)).toEqual(['city', 'city_note', 'old_city']);
  });

  it('lists memories expiring inside the window, soonest first', () => {
    const memories = [
      { key: 'later', value: '', expiresAt: '2027-01-10T00:00:00.000Z' },
      { key: 'soon', value: '', expiresAt: '2026-12-28T00:00:00.000Z' },
      { key: 'sooner', value: '', expiresAt: '2026-12-27T00:00:00.000Z' },
      { key: 'expired', value: '', expiresAt: '2026-12-25T00:00:00.000Z' },
      { key: 'never', value: '' },
    ];
    expect(findExpiringMemories(memories, 7, NOW).map((m) => m.key)).toEqual(['sooner', 'soon']);
    expect(findExpiringMemories(memories, 0, NOW)).toEqual([]);
  });

  it('validates optional metadata fields without clearing absent ones', () => {
    expect(normalizeMemoryMetadataInput({})).toEqual({ valid: true, patch: {} });
    expect(
      normalizeMemoryMetadataInput({
        source: 'agent',
        confidence: 0.5,
        metadata: { tags: ['food'], conversationId: 'c1' },
      }),
    ).toEqual({
      valid: true,
      patch: {
        source: 'agent',
        confidence: 0.5,
        metadata: { tags: ['food'], conversationId: 'c1' },
      },
    });
    expect(normalizeMemoryMetadataInput({ confidence: 0 }).valid).toBe(true);
    expect(normalizeMemoryMetadataInput({ confidence: 1 }).valid).toBe(true);

    expect(normalizeMemoryMetadataInput({ source: 'other' })).toEqual({
      valid: false,
      error: 'source must be one of user, agent, import, system.',
    });
    expect(normalizeMemoryMetadataInput({ confidence: -0.1 }).valid).toBe(false);
    expect(normalizeMemoryMetadataInput({ confidence: 1.1 }).valid).toBe(false);
    expect(normalizeMemoryMetadataInput({ confidence: 'high' }).valid).toBe(false);
    expect(normalizeMemoryMetadataInput({ metadata: [] }).valid).toBe(false);
    expect(normalizeMemoryMetadataInput({ metadata: null })).toEqual({
      valid: true,
      patch: { metadata: null },
    });
    expect(
      normalizeMemoryMetadataInput(JSON.parse('{"metadata":{"nested":{"__proto__":{"x":1}}}}'))
        .valid,
    ).toBe(false);
    expect(normalizeMemoryMetadataInput({ metadata: { constructor: 'x' } }).valid).toBe(false);
    expect(normalizeMemoryMetadataInput({ metadata: { blob: 'x'.repeat(5000) } }).valid).toBe(
      false,
    );
  });

  it('treats null or empty metadata fields as explicit clears', () => {
    expect(
      normalizeMemoryMetadataInput({ source: null, confidence: null, metadata: null }),
    ).toEqual({
      valid: true,
      patch: { source: null, confidence: null, metadata: null },
    });
    expect(normalizeMemoryMetadataInput({ source: '' })).toEqual({
      valid: true,
      patch: { source: null },
    });
    expect(normalizeMemoryMetadataInput({ metadata: {} })).toEqual({
      valid: true,
      patch: { metadata: null },
    });
  });
});
