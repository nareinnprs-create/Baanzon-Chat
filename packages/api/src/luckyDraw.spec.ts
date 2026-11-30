import {
  LUCKY_DRAW,
  campaignPhase,
  drawSelection,
  entrySetHash,
  isCampaignOpen,
  makeEntryNumber,
  seedHash,
  shuffle,
} from './luckyDraw';

const at = (iso: string) => new Date(iso);

describe('campaignPhase', () => {
  it('is upcoming before the start instant', () => {
    expect(campaignPhase(at('2026-11-29T23:59:59+05:30'))).toBe('upcoming');
  });

  it('is open at the start and through the end instant', () => {
    expect(campaignPhase(at('2026-11-30T00:00:00+05:30'))).toBe('open');
    expect(campaignPhase(at('2026-12-31T23:59:59+05:30'))).toBe('open');
  });

  it('is closed after the end and drawn once the draw ran', () => {
    expect(campaignPhase(at('2027-01-01T00:00:00+05:30'))).toBe('closed');
    expect(campaignPhase(at('2027-01-01T12:00:00+05:30'), LUCKY_DRAW, true)).toBe('drawn');
  });

  it('treats the instants as absolute, not server-local', () => {
    // 2026-11-30 00:00 IST is 2026-11-29 18:30 UTC.
    expect(isCampaignOpen(new Date('2026-11-29T18:29:59Z'))).toBe(false);
    expect(isCampaignOpen(new Date('2026-11-29T18:30:00Z'))).toBe(true);
  });
});

describe('makeEntryNumber', () => {
  it('uses the unambiguous alphabet and the BZ prefix', () => {
    const value = makeEntryNumber(() => 0);
    expect(value).toBe('BZ-AAAAAA');
    expect(value).toMatch(/^BZ-[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('shuffle and drawSelection', () => {
  const entries = Array.from({ length: 40 }, (_, index) => ({ userId: `u${index}` }));

  it('shuffles deterministically for a fixed RNG', () => {
    const first = shuffle(entries, () => 0);
    const second = shuffle(entries, () => 0);
    expect(first).toEqual(second);
    expect(first).not.toEqual(entries);
  });

  it('picks ten winners and twenty alternates without overlap', () => {
    const { winners, alternates } = drawSelection(entries, LUCKY_DRAW, () => 0);
    expect(winners).toHaveLength(10);
    expect(alternates).toHaveLength(20);
    const ids = new Set([...winners, ...alternates].map((entry) => entry.userId));
    expect(ids.size).toBe(30);
  });

  it('handles a pool smaller than the winner count', () => {
    const { winners, alternates } = drawSelection(entries.slice(0, 3), LUCKY_DRAW, () => 0);
    expect(winners).toHaveLength(3);
    expect(alternates).toHaveLength(0);
  });
});

describe('hashes', () => {
  it('hashes the seed and the entrant set stably', () => {
    expect(seedHash('abc')).toHaveLength(64);
    expect(seedHash('abc')).toBe(seedHash('abc'));
    expect(entrySetHash([{ userId: 'b' }, { userId: 'a' }])).toBe(
      entrySetHash([{ userId: 'a' }, { userId: 'b' }]),
    );
    expect(entrySetHash([{ userId: 'a' }])).not.toBe(entrySetHash([{ userId: 'b' }]));
  });
});
