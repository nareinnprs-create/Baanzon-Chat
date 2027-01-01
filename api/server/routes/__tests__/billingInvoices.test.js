jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: '507f1f77bcf86cd799439011', email: 'u1@example.com' };
  next();
});

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: () => (_req, _res, next) => next(),
}));

jest.mock('~/server/middleware/requireAdminMfa', () => (_req, _res, next) => next());

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: { ACCESS_ADMIN: 'access:admin' },
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('~/server/services/billing/usage', () => ({
  setSubscription: jest.fn(),
  grantPack: jest.fn(),
  revokePack: jest.fn(),
  summary: jest.fn(() => jest.fn()),
}));

jest.mock('~/server/services/billing/student', () => ({ status: jest.fn() }));

const mockPayments = [
  {
    _id: 'pay-row-1',
    source: 'dodo',
    userId: '507f1f77bcf86cd799439011',
    externalId: 'pay_1',
    product: 'pro',
    tier: 'pro',
    kind: 'subscription',
    amount: 999,
    currency: 'INR',
    status: 'paid',
    createdAt: new Date('2026-12-27T00:00:00.000Z'),
  },
];
const mockPlanInvoices = [
  {
    id: 'inv1',
    invoiceNumber: 'BZP-202612-0001',
    date: '2026-12-27',
    planId: 'pro',
    planName: 'Pro',
    amountInr: 999,
    grandTotalInr: 999,
    gstRate: 18,
    taxableValueInr: 846.61,
    cgst: 76.19,
    sgst: 76.2,
    igst: 0,
    totalGstInr: 152.39,
    interState: false,
    placeOfSupply: 'Maharashtra',
    sellerGstin: '27ABCDE1234F1Z0',
    buyerGstin: '',
    status: 'issued',
    referenceId: 'dodo:pay_1',
  },
];

jest.mock('~/db/models', () => ({
  BillingPayment: {
    find: jest.fn(() => ({
      sort: () => ({ limit: () => ({ lean: async () => mockPayments }) }),
    })),
    findOne: jest.fn(() => ({ lean: async () => mockPayments[0] })),
  },
  BillingWebhookEvent: {},
}));

const mockDb = {
  listIndiaRecords: jest.fn(async (_userId, kind) =>
    kind === 'india_plan_invoice' ? mockPlanInvoices.map((row) => ({ id: row.id, data: row })) : [],
  ),
  getIndiaRecord: jest.fn(async (_userId, kind, id) =>
    kind === 'india_plan_invoice' && id === 'inv1'
      ? { id: 'inv1', data: mockPlanInvoices[0] }
      : null,
  ),
  createIndiaRecord: jest.fn(),
};
jest.mock('~/models', () => mockDb);

jest.mock(
  '@librechat/api',
  () => ({
    buildInvoicePdf: jest.fn(() => Buffer.from('%PDF-1.4 fake')),
    generateIndiaPlanInvoice: jest.fn(),
  }),
  { virtual: true },
);

const mongoose = require('mongoose');
const express = require('express');
const request = require('supertest');
const router = require('../billing-payments');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/billing', router);
  return app;
}

describe('billing invoices with GST plan invoices', () => {
  beforeAll(() => {
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    mongoose.connection.db = { collection: () => ({ findOneAndUpdate: async () => ({ seq: 1 }) }) };
  });

  it('joins tax/GSTIN metadata onto payment rows and downloads a PDF', async () => {
    const res = await request(buildApp()).get('/api/billing/invoices');
    expect(res.status).toBe(200);
    expect(res.body.invoices).toHaveLength(1);
    expect(res.body.invoices[0]).toMatchObject({
      id: 'pay-row-1',
      source: 'dodo',
      invoiceNumber: 'BZP-202612-0001',
      gstin: { seller: '27ABCDE1234F1Z0', buyer: null },
      tax: {
        gstRate: 18,
        taxableValueInr: 846.61,
        totalGstInr: 152.39,
        grandTotalInr: 999,
      },
      downloadUrl: '/api/billing/invoices/inv1/download',
    });

    const pdf = await request(buildApp()).get('/api/billing/invoices/inv1/download');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('BZP-202612-0001.pdf');
    expect(pdf.body.toString()).toContain('%PDF');
  });

  it('lists unmatched plan invoices as tax invoices and records plan invoices by reference', async () => {
    const { recordPlanInvoice } = require('~/server/services/billing/indiaInvoices');
    const { generateIndiaPlanInvoice } = require('@librechat/api');
    generateIndiaPlanInvoice.mockResolvedValue({ invoice: mockPlanInvoices[0] });
    const recorded = await recordPlanInvoice({
      userId: '507f1f77bcf86cd799439011',
      planId: 'pro',
      planName: 'Pro',
      amountInr: 999,
      referenceId: 'dodo:pay_1',
    });
    expect(recorded).toMatchObject({ invoiceNumber: 'BZP-202612-0001' });
    expect(generateIndiaPlanInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        planId: 'pro',
        planName: 'Pro',
        amountInr: 999,
        referenceId: 'dodo:pay_1',
      }),
    );
  });
});
