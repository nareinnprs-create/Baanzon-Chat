const express = require('express');
const mongoose = require('mongoose');
const {
  createBusinessHandlers,
  createDeepResearchLlm,
  createOcrAdapter,
} = require('@librechat/api');
const db = require('~/models');
const configMiddleware = require('~/server/middleware/config/app');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');

const router = express.Router();

const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createDeepResearchLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        model: process.env.BUSINESS_MODEL || 'baanzon-lite',
      })
    : undefined;

const ocr = createOcrAdapter({
  url: process.env.OCR_API_URL,
  apiKey: process.env.OCR_API_KEY,
  env: process.env,
});

/**
 * SME Business: WhatsApp copilot, GST billing, udhaar ledger and bill
 * OCR/cashflow. External providers (LLM, OCR, UPI) are env-configured and
 * deterministic mock modes apply when they are not configured.
 */
const handlers = createBusinessHandlers({
  store: {
    createIndiaRecord: db.createIndiaRecord,
    listIndiaRecords: db.listIndiaRecords,
    getIndiaRecord: db.getIndiaRecord,
    updateIndiaRecord: db.updateIndiaRecord,
    deleteIndiaRecord: db.deleteIndiaRecord,
  },
  llm,
  ocr,
  upiVpa: process.env.UPI_VPA,
  businessName: process.env.BUSINESS_NAME,
  nextInvoiceNumber: async ({ docType, now }) => {
    const prefixMap = {
      invoice: 'INV',
      quotation: 'QUO',
      po: 'PO',
      credit_note: 'CN',
      debit_note: 'DN',
    };
    const prefix = prefixMap[docType] || 'INV';
    const ist = new Date(now.getTime() + 330 * 60 * 1000);
    const period = `${ist.getUTCFullYear()}${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
    const key = `invoice:${prefix}:${period}`;
    const counter = await mongoose.connection.db
      .collection('india_counters')
      .findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      );
    const seq = counter?.seq ?? counter?.value?.seq ?? 1;
    return `${prefix}-${period}-${String(seq).padStart(4, '0')}`;
  },
  env: process.env,
  enforcement: {
    env: process.env,
    resolvePlan: async (userId) => {
      const user = await db.getUserById?.(userId, 'subscriptionTier subscriptionStatus');
      const tier = String(user?.subscriptionTier || 'free').toLowerCase();
      if (user?.subscriptionStatus === 'canceled' || user?.subscriptionStatus === 'expired') {
        return 'free';
      }
      return tier;
    },
    recordUsage: async ({ userId, action, credits, metadata }) => {
      await db.createUsageRecord?.({
        scope: 'user',
        userId,
        key: `india.${action}`,
        value: credits,
        unit: 'credit',
        metadata,
      });
    },
  },
});

// Inbound accounting webhook: authenticated by HMAC signature, not a user JWT.
router.post(
  '/accounting/webhook',
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  }),
  handlers.accountingWebhook,
);

router.use(requireJwtAuth, configMiddleware);

router.post('/whatsapp-copilot', handlers.whatsappCopilot);
router.get('/invoices', handlers.listInvoices);
router.post('/invoices', handlers.createInvoice);
router.get('/invoices/:id', handlers.getInvoice);
router.patch('/invoices/:id', handlers.updateInvoice);
router.post('/invoices/:id/payment', handlers.recordPayment);
router.get('/invoices/:id/export', handlers.exportInvoice);
router.post('/invoices/:id/sync-accounting', handlers.syncInvoiceAccounting);
router.post('/invoices/:id/submit-einvoice', handlers.submitEInvoice);
router.get('/reports/gst.csv', handlers.exportGstCsv);
router.get('/reports/gstr1.json', handlers.exportGstr1Json);
router.get('/reports/gstr3b.json', handlers.exportGstr3bJson);
router.get('/reports/accounting.csv', handlers.exportAccountingCsv);
router.get('/reports', handlers.getReports);
router.get('/customers', handlers.listCustomers);
router.post('/customers', handlers.createCustomer);
router.get('/udhaar', handlers.listUdhaar);
router.post('/udhaar/entries', handlers.createUdhaarEntry);
router.post('/udhaar/reminders', handlers.generateReminders);
router.get('/expenses', handlers.listExpenses);
router.post('/expenses', handlers.createExpense);
router.post('/expenses/from-bill', handlers.createExpenseFromBill);
router.get('/cashflow', handlers.getCashflow);
router.get('/consents', handlers.listConsents);
router.post('/consents', handlers.recordConsent);

module.exports = router;
