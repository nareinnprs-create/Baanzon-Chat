import type { IndiaStore, IndiaStoreRecord } from './errors';
import {
  INDIA_EXPERTS,
  bookIndiaExpert,
  getIndiaExpert,
  listIndiaExperts,
  rateIndiaExpert,
} from './marketplace';

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const clone = (row: Required<IndiaStoreRecord>) => ({ ...row, data: { ...row.data } });
  const store: IndiaStore = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${seq}`;
      const row = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: `2026-12-22T00:00:${String(seq).padStart(2, '0')}.000Z`,
        updatedAt: `2026-12-22T00:00:${String(seq).padStart(2, '0')}.000Z`,
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(userId, kind, options = {}) {
      let list = [...rows.values()].filter((r) => r.user === userId && r.kind === kind);
      if (options.filter) {
        list = list.filter((r) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => r.data[key] === value,
          ),
        );
      }
      return list.slice(0, options.limit ?? 50).map(clone);
    },
    async getIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      return row && row.user === userId && row.kind === kind ? clone(row) : null;
    },
    async updateIndiaRecord(userId, kind, id, patch) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      row.data = { ...row.data, ...patch };
      return clone(row);
    },
    async deleteIndiaRecord() {
      return false;
    },
  };
  return { store, rows };
}

describe('Indian expert agents marketplace (H4)', () => {
  it('seeds verified experts across required roles', () => {
    expect(INDIA_EXPERTS.length).toBeGreaterThanOrEqual(7);
    const roles = INDIA_EXPERTS.map((expert) => expert.role);
    expect(roles).toEqual(
      expect.arrayContaining([
        'ca-gst',
        'doctor-educator',
        'upsc-mentor',
        'dsa-coach',
        'thesis-advisor',
        'career-counsellor',
        'legal-tax',
      ]),
    );
    for (const expert of INDIA_EXPERTS) {
      expect(expert.name).toBeTruthy();
      expect(expert.verificationBadge).toContain('Verified');
      expect(expert.languages.length).toBeGreaterThan(0);
      expect(expert.priceInr).toBeGreaterThan(0);
      expect(expert.reviews.length).toBeGreaterThan(0);
      expect(expert.reviews.every((item) => item.rating >= 1 && item.rating <= 5)).toBe(true);
    }
  });

  it('lists experts with computed ratings, filters by role and searches', async () => {
    const { experts } = await listIndiaExperts();
    expect(experts).toHaveLength(INDIA_EXPERTS.length);
    const ca = experts.find((expert) => expert.id === 'ca-gst-advisor')!;
    expect(ca.verified).toBe(true);
    expect(ca.rating).toBeCloseTo((5 + 5 + 4) / 3, 2);
    expect(ca.reviewCount).toBe(3);

    const upsc = await listIndiaExperts({ role: 'upsc' });
    expect(upsc.experts.map((expert) => expert.id)).toEqual(['upsc-mentor']);

    const hindi = await listIndiaExperts({ q: 'hindi' });
    expect(hindi.experts.length).toBeGreaterThan(0);
    expect(hindi.experts.every((expert) => expert.languages.includes('Hindi'))).toBe(true);

    const thesis = await listIndiaExperts({ q: 'thesis' });
    expect(thesis.experts.map((expert) => expert.id)).toContain('thesis-advisor');

    expect((await listIndiaExperts({ q: 'zzz-none' })).experts).toEqual([]);
  });

  it('gets an expert and rejects unknown ids', async () => {
    const { expert } = await getIndiaExpert({ expertId: 'dsa-coach' });
    expect(expert.name).toBe('Ananya Iyer');
    expect(expert.verified).toBe(true);
    await expect(getIndiaExpert({ expertId: 'ghost' })).rejects.toMatchObject({ status: 404 });
  });

  it('rates an expert with validation, persists and updates existing rating', async () => {
    const { store, rows } = makeStore();
    const rated = await rateIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { rating: 5, review: 'Great session' },
    });
    expect(rated.ok).toBe(true);
    expect(rated.rating).toMatchObject({
      expertId: 'dsa-coach',
      rating: 5,
      review: 'Great session',
    });
    expect(rows.size).toBe(1);
    const stored = [...rows.values()][0];
    expect(stored.kind).toBe('india_expert_rating');
    // seed has 5, 5, 4 plus new 5 => (5+5+4+5)/4 = 4.75
    expect(rated.expert.reviewCount).toBe(4);
    expect(rated.expert.rating).toBe(4.75);
    expect(
      rated.expert.reviews.some((item) => item.author === 'You' && item.review === 'Great session'),
    ).toBe(true);

    const updated = await rateIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { rating: 1, review: 'Changed my mind' },
    });
    expect(updated.rating.id).toBe(rated.rating.id);
    expect(rows.size).toBe(1);
    expect(updated.expert.reviewCount).toBe(4);
    expect(updated.expert.rating).toBe(3.75);

    for (const bad of [0, 6, 2.5, 'five', null, undefined]) {
      await expect(
        rateIndiaExpert({
          db: store,
          userId: 'u1',
          expertId: 'dsa-coach',
          body: { rating: bad },
        }),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      rateIndiaExpert({
        db: store,
        userId: 'u1',
        expertId: 'dsa-coach',
        body: { rating: 4, review: 'x'.repeat(2001) },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      rateIndiaExpert({
        db: store,
        userId: 'u1',
        expertId: 'ghost',
        body: { rating: 4 },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('books an expert with validation and persists the booking', async () => {
    const { store, rows } = makeStore();
    const booked = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST registration for a new shop', slot: '2026-12-24 11:00 IST' },
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(booked.ok).toBe(true);
    expect(booked.booking).toMatchObject({
      expertId: 'ca-gst-advisor',
      expertName: 'CA Priya Sharma',
      topic: 'GST registration for a new shop',
      slot: '2026-12-24 11:00 IST',
      status: 'requested',
      priceInr: 499,
      currency: 'INR',
    });
    expect(rows.size).toBe(1);
    const stored = [...rows.values()][0];
    expect(stored.kind).toBe('india_expert_booking');
    expect(stored.data).toMatchObject({
      expertId: 'ca-gst-advisor',
      topic: 'GST registration for a new shop',
    });

    const noSlot = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'ITR filing' },
    });
    expect(noSlot.booking.slot).toBeNull();

    await expect(
      bookIndiaExpert({ db: store, userId: 'u1', expertId: 'ca-gst-advisor', body: {} }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      bookIndiaExpert({
        db: store,
        userId: 'u1',
        expertId: 'ca-gst-advisor',
        body: { topic: 'Tax', slot: 123 },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      bookIndiaExpert({
        db: store,
        userId: 'u1',
        expertId: 'ghost',
        body: { topic: 'Tax' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
