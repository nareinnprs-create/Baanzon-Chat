import type { IndiaStore, IndiaStoreRecord } from './errors';
import {
  INDIA_EXPERTS,
  INDIA_EXPERT_BOOKING_TRANSITIONS,
  INDIA_EXPERT_PAYOUT_TRANSITIONS,
  INDIA_MARKETPLACE_AUDIT_KIND,
  bookIndiaExpert,
  canTransitionExpertBooking,
  canTransitionExpertPayout,
  cancelIndiaExpertBooking,
  getIndiaExpert,
  getIndiaExpertPayoutLedger,
  initiateIndiaExpertPayment,
  listIndiaExpertBookings,
  listIndiaExperts,
  parseIndiaExpertBookingStatus,
  parseIndiaExpertPayoutStatus,
  rateIndiaExpert,
  refundIndiaExpertBooking,
  requestIndiaExpertPayout,
  rescheduleIndiaExpertBooking,
  resolveMarketplaceConfig,
  settleIndiaExpertBookingPayment,
  updateIndiaExpertBookingStatus,
  updateIndiaExpertPayoutStatus,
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
    async updateIndiaRecordIf(userId, kind, id, expected, patch) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      for (const [key, value] of Object.entries(expected)) {
        if (row.data[key] !== value) return null;
      }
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

  it('defaults payment and lead fields and stores booking notes', async () => {
    const { store } = makeStore();
    const booked = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Mock interview', slot: 'Sat 5 PM', notes: 'Focus on DP' },
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(booked.booking).toMatchObject({
      status: 'requested',
      paymentStatus: 'unpaid',
      leadStatus: 'new',
      notes: 'Focus on DP',
      updatedAt: '2026-12-22T10:00:00.000Z',
    });
    await expect(
      bookIndiaExpert({
        db: store,
        userId: 'u1',
        expertId: 'dsa-coach',
        body: { topic: 'Mock interview', notes: 42 },
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('enforces booking status transitions and records payment/lead status', async () => {
    expect(INDIA_EXPERT_BOOKING_TRANSITIONS).toEqual({
      requested: ['confirmed', 'cancelled'],
      confirmed: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
    });
    expect(canTransitionExpertBooking('requested', 'confirmed')).toBe(true);
    expect(canTransitionExpertBooking('requested', 'completed')).toBe(false);
    expect(canTransitionExpertBooking('requested', 'requested')).toBe(true);
    expect(canTransitionExpertBooking('completed', 'cancelled')).toBe(false);
    expect(() => parseIndiaExpertBookingStatus('pending')).toThrow(/must be one of/);

    const { store } = makeStore();
    const booked = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST notice', slot: 'Mon 11 AM' },
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    const bookingId = booked.booking.id;

    const confirmed = await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId,
      body: { status: 'confirmed', paymentStatus: 'pending', leadStatus: 'contacted' },
      now: new Date('2026-12-22T11:00:00.000Z'),
    });
    expect(confirmed.booking).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'pending',
      leadStatus: 'contacted',
      updatedAt: '2026-12-22T11:00:00.000Z',
    });

    const completed = await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId,
      body: { status: 'completed', paymentStatus: 'paid', leadStatus: 'converted' },
      now: new Date('2026-12-23T11:00:00.000Z'),
    });
    expect(completed.booking).toMatchObject({
      status: 'completed',
      paymentStatus: 'paid',
      leadStatus: 'converted',
      completedAt: '2026-12-23T11:00:00.000Z',
    });

    await expect(
      updateIndiaExpertBookingStatus({
        db: store,
        userId: 'u1',
        bookingId,
        body: { status: 'cancelled' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      cancelIndiaExpertBooking({ db: store, userId: 'u1', bookingId }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      rescheduleIndiaExpertBooking({
        db: store,
        userId: 'u1',
        bookingId,
        body: { slot: 'Tue 4 PM' },
      }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      updateIndiaExpertBookingStatus({ db: store, userId: 'u1', bookingId, body: {} }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      updateIndiaExpertBookingStatus({
        db: store,
        userId: 'u1',
        bookingId,
        body: { paymentStatus: 'part-paid' },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      updateIndiaExpertBookingStatus({
        db: store,
        userId: 'u1',
        bookingId: 'missing',
        body: { status: 'confirmed' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('lists, reschedules and cancels bookings with validation', async () => {
    const { store, rows } = makeStore();
    const first = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'DSA mock', slot: 'Mon 5 PM' },
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    const second = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'upsc-mentor',
      body: { topic: 'Essay review' },
      now: new Date('2026-12-22T10:05:00.000Z'),
    });
    await bookIndiaExpert({
      db: store,
      userId: 'u2',
      expertId: 'dsa-coach',
      body: { topic: 'Other user' },
    });

    const all = await listIndiaExpertBookings({ db: store, userId: 'u1' });
    expect(all.bookings).toHaveLength(2);
    const byExpert = await listIndiaExpertBookings({
      db: store,
      userId: 'u1',
      expertId: 'upsc-mentor',
    });
    expect(byExpert.bookings.map((booking) => booking.id)).toEqual([second.booking.id]);

    const rescheduled = await rescheduleIndiaExpertBooking({
      db: store,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { slot: 'Wed 6 PM' },
      now: new Date('2026-12-22T12:00:00.000Z'),
    });
    expect(rescheduled.booking.slot).toBe('Wed 6 PM');
    expect(rescheduled.booking.status).toBe('requested');

    await expect(
      rescheduleIndiaExpertBooking({
        db: store,
        userId: 'u1',
        bookingId: first.booking.id,
        body: {},
      }),
    ).rejects.toMatchObject({ status: 400 });

    const cancelled = await cancelIndiaExpertBooking({
      db: store,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { reason: 'Schedule clash', paymentStatus: 'refunded' },
      now: new Date('2026-12-22T13:00:00.000Z'),
    });
    expect(cancelled.booking).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'refunded',
      cancelReason: 'Schedule clash',
      cancelledAt: '2026-12-22T13:00:00.000Z',
    });
    const cancelAgain = await cancelIndiaExpertBooking({
      db: store,
      userId: 'u1',
      bookingId: first.booking.id,
    });
    expect(cancelAgain.booking.status).toBe('cancelled');

    const cancelledOnly = await listIndiaExpertBookings({
      db: store,
      userId: 'u1',
      status: 'cancelled',
    });
    expect(cancelledOnly.bookings.map((booking) => booking.id)).toEqual([first.booking.id]);
    await expect(
      listIndiaExpertBookings({ db: store, userId: 'u1', status: 'bogus' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      cancelIndiaExpertBooking({ db: store, userId: 'u1', bookingId: 'missing' }),
    ).rejects.toMatchObject({ status: 404 });

    // Legacy booking records without payment/lead fields hydrate with defaults.
    rows.set('legacy', {
      id: 'legacy',
      user: 'u1',
      kind: 'india_expert_booking',
      data: {
        expertId: 'dsa-coach',
        expertName: 'Ananya Iyer',
        topic: 'Old',
        slot: null,
        status: 'requested',
        priceInr: 299,
        currency: 'INR',
      },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    const legacy = await listIndiaExpertBookings({ db: store, userId: 'u1' });
    expect(legacy.bookings.find((booking) => booking.id === 'legacy')).toMatchObject({
      status: 'requested',
      paymentStatus: 'unpaid',
      leadStatus: 'new',
      slot: null,
    });
  });
});

describe('marketplace payment status + payout ledger (D15)', () => {
  it('initializes payment/payout fields on booking and parses payout statuses', async () => {
    const { store } = makeStore();
    const { booking } = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST notice' },
      now: new Date('2026-12-26T10:00:00.000Z'),
    });
    expect(booking).toMatchObject({
      paymentStatus: 'unpaid',
      paymentProvider: 'manual',
      payoutStatus: 'not_configured',
      priceInr: 499,
      platformFeePct: 15,
      platformFeeInr: 74.85,
      platformFeeGstPct: 18,
      platformFeeGstInr: 13.47,
      tdsPct: 1,
      tdsInr: 4.99,
      payoutAmountInr: 405.69,
    });
    expect(parseIndiaExpertPayoutStatus('pending')).toBe('pending');
    expect(() => parseIndiaExpertPayoutStatus('bogus')).toThrow('payoutStatus must be one of');
  });

  it('initiates payment through the manual provider by default and guards statuses', async () => {
    const { store } = makeStore();
    const { booking } = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Mock interview' },
    });
    const initiated = await initiateIndiaExpertPayment({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      now: new Date('2026-12-26T11:00:00.000Z'),
    });
    expect(initiated).toMatchObject({
      ok: true,
      status: 'pending',
      provider: 'manual',
      configured: true,
      paymentStatus: 'pending',
    });
    expect(initiated.booking.paymentStatus).toBe('pending');
    expect(initiated.booking.paymentProvider).toBe('manual');
    expect(initiated.booking.payoutStatus).toBe('not_configured');
    expect(initiated.message).toContain('manual');

    await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      body: { paymentStatus: 'paid', status: 'confirmed' },
      now: new Date('2026-12-26T12:00:00.000Z'),
    });
    await expect(
      initiateIndiaExpertPayment({ db: store, userId: 'u1', bookingId: booking.id }),
    ).rejects.toMatchObject({ status: 409 });

    const other = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Second' },
    });
    await cancelIndiaExpertBooking({
      db: store,
      userId: 'u1',
      bookingId: other.booking.id,
    });
    await expect(
      initiateIndiaExpertPayment({ db: store, userId: 'u1', bookingId: other.booking.id }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('moves payout to pending on paid, cancels on refund, and builds ledger summary', async () => {
    const { store } = makeStore();
    const first = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
    });
    const second = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'DSA' },
    });
    const third = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'upsc-mentor',
      body: { topic: 'UPSC' },
    });

    const paid = await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { paymentStatus: 'paid' },
      now: new Date('2026-12-26T12:00:00.000Z'),
    });
    expect(paid.booking).toMatchObject({
      paymentStatus: 'paid',
      payoutStatus: 'pending',
      paidAt: '2026-12-26T12:00:00.000Z',
      payoutAmountInr: 405.69,
    });

    const refunded = await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { paymentStatus: 'paid' },
    });
    expect(refunded.booking.payoutStatus).toBe('pending');
    const cancelled = await cancelIndiaExpertBooking({
      db: store,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { paymentStatus: 'refunded' },
    });
    expect(cancelled.booking.payoutStatus).toBe('cancelled');

    const payout = await requestIndiaExpertPayout({
      db: store,
      userId: 'u1',
      bookingId: first.booking.id,
      now: new Date('2026-12-26T13:00:00.000Z'),
    });
    expect(payout).toMatchObject({
      ok: true,
      status: 'pending',
      provider: 'manual',
      configured: true,
      payoutStatus: 'pending',
    });
    expect(payout.booking.payoutRequestedAt).toBe('2026-12-26T13:00:00.000Z');

    await expect(
      requestIndiaExpertPayout({ db: store, userId: 'u1', bookingId: third.booking.id }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      requestIndiaExpertPayout({ db: store, userId: 'u1', bookingId: second.booking.id }),
    ).rejects.toMatchObject({ status: 409 });

    const ledger = await getIndiaExpertPayoutLedger({ db: store, userId: 'u1' });
    expect(ledger.provider).toBe('manual');
    expect(ledger.configured).toBe(true);
    expect(ledger.entries.map((entry) => entry.bookingId).sort()).toEqual(
      [first.booking.id, second.booking.id].sort(),
    );
    expect(ledger.summary).toMatchObject({
      pendingCount: 1,
      pendingInr: 405.69,
      cancelledCount: 1,
      notConfiguredCount: 1,
    });
    expect(ledger.entries[0].invoiceNumber).toContain('MKT-');
    expect(ledger.entries[0].tdsInr).toBeGreaterThan(0);
    expect(ledger.disclaimer).toContain('settled manually');
  });

  it('settles payment manually with idempotency, ownership and audit/usage records', async () => {
    const { store, rows } = makeStore();
    const createUsageRecord = jest.fn().mockResolvedValue({});
    const db = Object.assign(store, { createUsageRecord });
    const { booking } = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST notice' },
      now: new Date('2026-12-26T10:00:00.000Z'),
    });

    const settled = await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: booking.id,
      body: { paymentRef: 'UTR123', note: 'Cash received' },
      now: new Date('2026-12-26T11:00:00.000Z'),
    });
    expect(settled).toMatchObject({
      ok: true,
      idempotent: false,
      provider: 'manual',
      paymentStatus: 'paid',
      payoutStatus: 'pending',
      booking: {
        id: booking.id,
        paymentStatus: 'paid',
        paymentProvider: 'manual',
        paymentRef: 'UTR123',
        paidAt: '2026-12-26T11:00:00.000Z',
        payoutStatus: 'pending',
      },
      auditId: expect.any(String),
    });
    const audits = [...rows.values()].filter((row) => row.kind === INDIA_MARKETPLACE_AUDIT_KIND);
    expect(audits).toHaveLength(1);
    expect(audits[0].data).toMatchObject({
      action: 'payment.settled',
      bookingId: booking.id,
      fromPaymentStatus: 'unpaid',
      toPaymentStatus: 'paid',
      provider: 'manual',
      paymentRef: 'UTR123',
      amountInr: 499,
      note: 'Cash received',
    });
    expect(createUsageRecord).toHaveBeenCalledWith({
      scope: 'user',
      userId: 'u1',
      key: 'india.marketplace.payment.settled',
      value: 499,
      unit: 'inr',
      metadata: { bookingId: booking.id, paymentRef: 'UTR123' },
    });

    const repeat = await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: booking.id,
      body: { paymentRef: 'UTR123' },
    });
    expect(repeat).toMatchObject({ ok: true, idempotent: true, paymentStatus: 'paid' });
    expect(
      [...rows.values()].filter((row) => row.kind === INDIA_MARKETPLACE_AUDIT_KIND),
    ).toHaveLength(1);
    expect(createUsageRecord).toHaveBeenCalledTimes(1);

    await expect(
      settleIndiaExpertBookingPayment({
        db,
        userId: 'u1',
        bookingId: booking.id,
        body: { paymentRef: 'DIFFERENT' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      settleIndiaExpertBookingPayment({ db, userId: 'u2', bookingId: booking.id }),
    ).rejects.toMatchObject({ status: 404 });

    const second = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Mock' },
    });
    await cancelIndiaExpertBooking({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
    });
    await expect(
      settleIndiaExpertBookingPayment({ db, userId: 'u1', bookingId: second.booking.id }),
    ).rejects.toMatchObject({ status: 409 });

    const third = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Refunded' },
    });
    await cancelIndiaExpertBooking({
      db,
      userId: 'u1',
      bookingId: third.booking.id,
      body: { paymentStatus: 'refunded' },
    });
    await expect(
      settleIndiaExpertBookingPayment({ db, userId: 'u1', bookingId: third.booking.id }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      settleIndiaExpertBookingPayment({
        db,
        userId: 'u1',
        bookingId: booking.id,
        body: { paymentRef: 42 },
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('transitions payout pending -> approved -> paid/failed with guards and ledger summary', async () => {
    expect(INDIA_EXPERT_PAYOUT_TRANSITIONS).toMatchObject({
      pending: ['approved', 'failed', 'cancelled'],
      approved: ['paid', 'failed'],
      paid: [],
      failed: ['pending'],
    });
    expect(canTransitionExpertPayout('pending', 'approved')).toBe(true);
    expect(canTransitionExpertPayout('pending', 'paid')).toBe(false);
    expect(canTransitionExpertPayout('approved', 'paid')).toBe(true);
    expect(canTransitionExpertPayout('approved', 'approved')).toBe(true);
    expect(canTransitionExpertPayout('paid', 'failed')).toBe(false);
    expect(parseIndiaExpertPayoutStatus('approved')).toBe('approved');
    expect(parseIndiaExpertPayoutStatus('failed')).toBe('failed');

    const { store, rows } = makeStore();
    const createUsageRecord = jest.fn().mockResolvedValue({});
    const db = Object.assign(store, { createUsageRecord });
    const first = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
      now: new Date('2026-12-26T10:00:00.000Z'),
    });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'approved' },
      }),
    ).rejects.toMatchObject({ status: 409 });

    await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { paymentRef: 'UTR1' },
      now: new Date('2026-12-26T11:00:00.000Z'),
    });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'paid', payoutRef: 'NEFT1' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'bogus' },
      }),
    ).rejects.toMatchObject({ status: 400 });

    const approved = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { payoutStatus: 'approved' },
      now: new Date('2026-12-26T12:00:00.000Z'),
    });
    expect(approved).toMatchObject({
      ok: true,
      idempotent: false,
      payoutStatus: 'approved',
      booking: {
        payoutStatus: 'approved',
        payoutApprovedAt: '2026-12-26T12:00:00.000Z',
      },
      auditId: expect.any(String),
    });
    const approveAgain = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { payoutStatus: 'approved' },
    });
    expect(approveAgain).toMatchObject({ ok: true, idempotent: true, payoutStatus: 'approved' });

    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'paid' },
      }),
    ).rejects.toMatchObject({ status: 400 });
    const paid = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { payoutStatus: 'paid', payoutRef: 'NEFT123' },
      now: new Date('2026-12-26T13:00:00.000Z'),
    });
    expect(paid).toMatchObject({
      ok: true,
      idempotent: false,
      payoutStatus: 'paid',
      booking: {
        payoutStatus: 'paid',
        payoutRef: 'NEFT123',
        payoutPaidAt: '2026-12-26T13:00:00.000Z',
      },
    });
    const paidAgain = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: first.booking.id,
      body: { payoutStatus: 'paid', payoutRef: 'NEFT123' },
    });
    expect(paidAgain).toMatchObject({ ok: true, idempotent: true, payoutStatus: 'paid' });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'paid', payoutRef: 'OTHER' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u1',
        bookingId: first.booking.id,
        body: { payoutStatus: 'failed' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      updateIndiaExpertPayoutStatus({
        db,
        userId: 'u2',
        bookingId: first.booking.id,
        body: { payoutStatus: 'paid', payoutRef: 'NEFT123' },
      }),
    ).rejects.toMatchObject({ status: 404 });

    const second = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'DSA' },
    });
    await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
    });
    const failed = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { payoutStatus: 'failed', note: 'bank rejected' },
      now: new Date('2026-12-26T14:00:00.000Z'),
    });
    expect(failed).toMatchObject({
      ok: true,
      payoutStatus: 'failed',
      booking: {
        payoutStatus: 'failed',
        payoutFailureReason: 'bank rejected',
        payoutFailedAt: '2026-12-26T14:00:00.000Z',
      },
    });
    const retried = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { payoutStatus: 'pending' },
      now: new Date('2026-12-26T15:00:00.000Z'),
    });
    expect(retried).toMatchObject({ ok: true, payoutStatus: 'pending' });
    const reapproved = await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { payoutStatus: 'approved' },
    });
    expect(reapproved.payoutStatus).toBe('approved');

    const auditActions = [...rows.values()]
      .filter((row) => row.kind === INDIA_MARKETPLACE_AUDIT_KIND)
      .map((row) => row.data.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'payment.settled',
        'payout.approved',
        'payout.paid',
        'payout.failed',
        'payout.pending',
      ]),
    );
    expect(createUsageRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        key: 'india.marketplace.payout.paid',
        unit: 'inr',
      }),
    );

    const ledger = await getIndiaExpertPayoutLedger({ db, userId: 'u1' });
    expect(ledger.summary).toMatchObject({
      approvedCount: 1,
      approvedInr: 243.09,
      paidCount: 1,
      paidInr: 405.69,
      failedCount: 0,
      failedInr: 0,
      pendingCount: 0,
    });
    expect(ledger.entries.find((entry) => entry.bookingId === first.booking.id)).toMatchObject({
      payoutStatus: 'paid',
      payoutApprovedAt: '2026-12-26T12:00:00.000Z',
      payoutPaidAt: '2026-12-26T13:00:00.000Z',
      payoutRef: 'NEFT123',
    });
  });

  it('resolves marketplace config, supports configurable fee and fails closed for unconfigured PSP', async () => {
    expect(resolveMarketplaceConfig({} as NodeJS.ProcessEnv)).toMatchObject({
      paymentProvider: 'manual',
      pspConfigured: false,
      platformFeePct: 15,
      tdsPct: 1,
      gstOnFeePct: 18,
      escrowEnabled: false,
    });
    const pspEnv = {
      MARKETPLACE_PAYMENT_PROVIDER: 'razorpay',
      MARKETPLACE_PLATFORM_FEE_PCT: '10',
      MARKETPLACE_TDS_PCT: '0',
      MARKETPLACE_GST_ON_FEE_PCT: '0',
    } as NodeJS.ProcessEnv;
    expect(resolveMarketplaceConfig(pspEnv)).toMatchObject({
      paymentProvider: 'razorpay',
      pspConfigured: false,
      platformFeePct: 10,
      tdsPct: 0,
      gstOnFeePct: 0,
    });

    const { store } = makeStore();
    const { booking } = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
      env: {
        MARKETPLACE_PAYMENT_PROVIDER: 'razorpay',
        MARKETPLACE_PLATFORM_FEE_PCT: '10',
        MARKETPLACE_TDS_PCT: '0',
        MARKETPLACE_GST_ON_FEE_PCT: '0',
      } as NodeJS.ProcessEnv,
    });
    expect(booking).toMatchObject({
      platformFeePct: 10,
      platformFeeInr: 49.9,
      platformFeeGstInr: 0,
      tdsInr: 0,
      payoutAmountInr: 449.1,
    });
    await expect(
      initiateIndiaExpertPayment({
        db: store,
        userId: 'u1',
        bookingId: booking.id,
        env: {
          MARKETPLACE_PAYMENT_PROVIDER: 'razorpay',
        } as NodeJS.ProcessEnv,
      }),
    ).rejects.toMatchObject({ status: 503, details: { code: 'psp_not_configured' } });

    const initiated = await initiateIndiaExpertPayment({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      env: {
        MARKETPLACE_PAYMENT_PROVIDER: 'razorpay',
        MARKETPLACE_PSP_KEY: 'key',
        MARKETPLACE_PSP_CHECKOUT_URL: 'https://psp.example/checkout',
        UPI_VPA: 'shop@upi',
      } as NodeJS.ProcessEnv,
    });
    expect(initiated).toMatchObject({
      status: 'pending',
      provider: 'razorpay',
      configured: true,
      checkout: {
        url: 'https://psp.example/checkout',
        amountInr: 499,
        currency: 'INR',
        provider: 'razorpay',
      },
    });
    const repeat = await initiateIndiaExpertPayment({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      env: {
        MARKETPLACE_PAYMENT_PROVIDER: 'razorpay',
        MARKETPLACE_PSP_KEY: 'key',
        MARKETPLACE_PSP_CHECKOUT_URL: 'https://psp.example/checkout',
      } as NodeJS.ProcessEnv,
    });
    expect(repeat).toMatchObject({ idempotent: true, provider: 'razorpay' });

    const manual = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'DSA' },
    });
    const manualInit = await initiateIndiaExpertPayment({
      db: store,
      userId: 'u1',
      bookingId: manual.booking.id,
      env: { MARKETPLACE_PAYMENT_PROVIDER: 'manual', UPI_VPA: 'shop@upi' } as NodeJS.ProcessEnv,
    });
    expect(manualInit.paymentLink).toContain('upi://pay?');
  });

  it('refunds bookings idempotently, blocks paid-out refunds and rolls back when audit fails', async () => {
    const { store, rows } = makeStore();
    const db = Object.assign(store, { createUsageRecord: jest.fn().mockResolvedValue({}) });
    const { booking } = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
    });
    await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: booking.id,
      body: { paymentRef: 'UTR1' },
    });
    const refunded = await refundIndiaExpertBooking({
      db,
      userId: 'u1',
      bookingId: booking.id,
      body: { reason: 'Expert unavailable', refundRef: 'RF1' },
    });
    expect(refunded).toMatchObject({
      ok: true,
      idempotent: false,
      paymentStatus: 'refunded',
      payoutStatus: 'cancelled',
      refundAmountInr: 499,
      auditId: expect.any(String),
      booking: {
        paymentStatus: 'refunded',
        payoutStatus: 'cancelled',
        refundReason: 'Expert unavailable',
        refundRef: 'RF1',
      },
    });
    const repeat = await refundIndiaExpertBooking({
      db,
      userId: 'u1',
      bookingId: booking.id,
    });
    expect(repeat).toMatchObject({ ok: true, idempotent: true, paymentStatus: 'refunded' });
    const audits = [...rows.values()].filter(
      (row) => row.kind === INDIA_MARKETPLACE_AUDIT_KIND && row.data.action === 'payment.refunded',
    );
    expect(audits).toHaveLength(1);

    const second = await bookIndiaExpert({
      db,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'DSA' },
    });
    await settleIndiaExpertBookingPayment({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
    });
    await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { payoutStatus: 'approved' },
    });
    await updateIndiaExpertPayoutStatus({
      db,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { payoutStatus: 'paid', payoutRef: 'NEFT1' },
    });
    await expect(
      refundIndiaExpertBooking({ db, userId: 'u1', bookingId: second.booking.id }),
    ).rejects.toMatchObject({ status: 409 });

    // audit failure rolls back settlement
    const failing = makeStore();
    let calls = 0;
    const failingDb: IndiaStore = {
      ...failing.store,
      async createIndiaRecord(userId, kind, data) {
        if (kind === INDIA_MARKETPLACE_AUDIT_KIND) {
          calls += 1;
          throw new Error('audit down');
        }
        return failing.store.createIndiaRecord(userId, kind, data);
      },
    };
    const third = await bookIndiaExpert({
      db: failingDb,
      userId: 'u1',
      expertId: 'upsc-mentor',
      body: { topic: 'UPSC' },
    });
    await expect(
      settleIndiaExpertBookingPayment({
        db: failingDb,
        userId: 'u1',
        bookingId: third.booking.id,
      }),
    ).rejects.toMatchObject({ status: 500, details: { code: 'audit_unavailable' } });
    expect(calls).toBe(1);
    const afterRollback = await failingDb.getIndiaRecord(
      'u1',
      'india_expert_booking',
      third.booking.id,
    );
    expect(afterRollback?.data.paymentStatus).toBe('unpaid');
  });

  it('enforces escrow release on completed sessions when enabled', async () => {
    const { store } = makeStore();
    const env = { MARKETPLACE_ESCROW_ENABLED: 'true' } as NodeJS.ProcessEnv;
    const { booking } = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
      env,
    });
    await settleIndiaExpertBookingPayment({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      env,
    });
    await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: booking.id,
      body: { status: 'confirmed' },
    });
    await expect(
      requestIndiaExpertPayout({
        db: store,
        userId: 'u1',
        bookingId: booking.id,
        env,
      }),
    ).rejects.toMatchObject({ status: 409, details: { code: 'escrow_release_pending' } });
  });
});

describe('marketplace owner transitions and payout retry', () => {
  it('lets the owner cancel or complete only, never confirm or set payment', async () => {
    const { store } = makeStore();
    const { transitionIndiaExpertBookingAsOwner } = require('./marketplace');
    const booked = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Mock', slot: 'Mon 5 PM' },
      now: new Date('2026-12-26T10:00:00.000Z'),
    });
    await expect(
      transitionIndiaExpertBookingAsOwner({
        db: store,
        userId: 'u1',
        bookingId: booked.booking.id,
        body: { status: 'confirmed' },
      }),
    ).rejects.toMatchObject({ status: 403 });
    const cancelled = await transitionIndiaExpertBookingAsOwner({
      db: store,
      userId: 'u1',
      bookingId: booked.booking.id,
      body: { status: 'cancelled', reason: 'Schedule clash' },
    });
    expect(cancelled.booking).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Schedule clash',
    });

    const second = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'dsa-coach',
      body: { topic: 'Second', slot: 'Tue 5 PM' },
    });
    await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { status: 'confirmed' },
    });
    const completed = await transitionIndiaExpertBookingAsOwner({
      db: store,
      userId: 'u1',
      bookingId: second.booking.id,
      body: { status: 'completed' },
    });
    expect(completed.booking).toMatchObject({
      status: 'completed',
      paymentStatus: 'unpaid',
    });
  });

  it('retries only failed payouts back to pending', async () => {
    const { store } = makeStore();
    const { retryIndiaExpertPayout } = require('./marketplace');
    const booked = await bookIndiaExpert({
      db: store,
      userId: 'u1',
      expertId: 'ca-gst-advisor',
      body: { topic: 'GST' },
    });
    await updateIndiaExpertBookingStatus({
      db: store,
      userId: 'u1',
      bookingId: booked.booking.id,
      body: { paymentStatus: 'paid' },
    });
    const pendingRetry = await retryIndiaExpertPayout({
      db: store,
      userId: 'u1',
      bookingId: booked.booking.id,
    });
    expect(pendingRetry).toMatchObject({ ok: true, idempotent: true, payoutStatus: 'pending' });
    await updateIndiaExpertPayoutStatus({
      db: store,
      userId: 'u1',
      bookingId: booked.booking.id,
      body: { payoutStatus: 'failed', note: 'bank down' },
    });
    const retried = await retryIndiaExpertPayout({
      db: store,
      userId: 'u1',
      bookingId: booked.booking.id,
    });
    expect(retried).toMatchObject({ ok: true, idempotent: false, payoutStatus: 'pending' });
  });
});
