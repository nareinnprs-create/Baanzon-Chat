import type { Response } from 'express';
import type { BusinessStore, IndiaRecordLike, OcrAdapter } from './types';
import type { ServerRequest } from '~/types/http';
import {
  amountInWordsInr,
  applyPayment,
  buildB2cRateSummary,
  buildBusinessReport,
  buildEInvoiceExport,
  buildGstr1Json,
  buildGstr3bSummary,
  buildHsnSummary,
  buildInvoice,
  buildUpiUri,
  buildWhatsAppShare,
  calculateGst,
  computeGstinChecksum,
  computeInvoiceStatus,
  decorateInvoice,
  exportAccountingCsv,
  exportGstrCsv,
  exportInvoiceCsv,
  exportInvoiceHtml,
  exportInvoiceXml,
  generateInvoiceNumber,
  gstinStateCode,
  indiaDateIso,
  isInterState,
  isValidGstin,
  type InvoiceData,
} from './billing';
import {
  AccountingSyncError,
  createAccountingSyncAdapter,
  createAccountingSyncQueue,
  resolveAccountingSyncConfig,
  syncInvoiceWithRetry,
  verifyAccountingWebhookSignature,
} from './accounting';
import {
  buildReminderMessage,
  buildUdhaarEntry,
  computeLedger,
  summarizeUdhaar,
  type UdhaarEntryData,
} from './udhaar';
import {
  EInvoiceError,
  createEInvoiceAdapter,
  resolveEInvoiceConfig,
  verifyEInvoiceSignature,
} from './einvoice';
import { buildExpense, createOcrAdapter, parseBillText, summarizeCashflow } from './expenses';
import { generateWhatsAppCopilot } from './whatsapp';
import { createBusinessHandlers } from './handlers';
import { BusinessValidationError } from './types';
import { signHmacPayload } from './signature';

const USER_ID = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-12-22T10:00:00.000Z');

const BILL_TEXT = `Sharma Kirana Store
GSTIN: 27ABCDE1234F1Z0
Invoice No: INV-204
Date: 21/12/2026
Rice 5kg 500.00
GST 5% 25.00
Grand Total: ₹525.00`;

function baseInvoice(overrides: Partial<InvoiceData> = {}): InvoiceData {
  return {
    ...buildInvoice(
      {
        customerName: 'Ravi',
        sellerName: 'Sharma Store',
        sellerState: 'Maharashtra',
        customerState: 'Karnataka',
        lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
      },
      { now: NOW },
    ),
    ...overrides,
  };
}

describe('G1 WhatsApp Business Copilot', () => {
  it('generates localized deterministic replies with language and tone', async () => {
    const result = await generateWhatsAppCopilot({
      intent: 'reply',
      message: 'Is delivery available?',
      context: { customerName: 'Ravi', businessName: 'Sharma Store' },
      language: 'hi',
      tone: 'formal',
    });
    expect(result.language).toBe('hi');
    expect(result.tone).toBe('formal');
    expect(result.generatedBy).toBe('template');
    expect(result.text).toContain('नमस्ते');
    expect(result.text).toContain('Ravi');
    expect(result.text).toContain('Sharma Store');
    expect(result.safety).toEqual({ safe: true, flags: [], action: 'none' });
  });

  it('builds Hinglish product, campaign, review and order status templates', async () => {
    const product = await generateWhatsAppCopilot({
      intent: 'product',
      language: 'hinglish',
      context: { productName: 'Masala Chai', description: 'Fresh Assam tea', price: 250 },
    });
    expect(product.tone).toBe('promotional');
    expect(product.text).toContain('Masala Chai');
    expect(product.text).toContain('₹250.00');

    const campaign = await generateWhatsAppCopilot({
      intent: 'campaign',
      language: 'ta',
      context: { headline: 'Diwali sale', offer: '20% off', cta: 'https://shop.example' },
    });
    expect(campaign.language).toBe('ta');
    expect(campaign.text).toContain('Diwali sale');
    expect(campaign.text).toContain('இப்போது ஆர்டர் செய்யுங்கள்');

    const positive = await generateWhatsAppCopilot({
      intent: 'review',
      context: { rating: 5, review: 'Great service' },
    });
    expect(positive.text).toContain('Thank you for your feedback');

    const negative = await generateWhatsAppCopilot({
      intent: 'review',
      language: 'hinglish',
      context: { rating: 1 },
    });
    expect(negative.text).toContain('maafi');

    const order = await generateWhatsAppCopilot({
      intent: 'order_status',
      language: 'hi',
      context: { orderId: 'ORD-9', status: 'shipped', eta: '24 Dec' },
    });
    expect(order.text).toContain('ORD-9');
    expect(order.text).toContain('shipped');
  });

  it('uses the optional LLM and falls back to templates on failure', async () => {
    const llm = { complete: jest.fn().mockResolvedValue('LLM reply text') };
    const llmResult = await generateWhatsAppCopilot(
      { intent: 'reply', message: 'Hello', language: 'en' },
      { llm },
    );
    expect(llmResult.generatedBy).toBe('llm');
    expect(llmResult.text).toBe('LLM reply text');

    const failing = { complete: jest.fn().mockRejectedValue(new Error('gateway down')) };
    const fallback = await generateWhatsAppCopilot(
      { intent: 'reply', message: 'Hello', language: 'en' },
      { llm: failing },
    );
    expect(fallback.generatedBy).toBe('template');
    expect(fallback.text).toContain('Hello');
  });

  it('replaces unsafe output and validates intent', async () => {
    const unsafe = await generateWhatsAppCopilot({
      intent: 'reply',
      message: 'Please share your OTP and password',
      language: 'en',
    });
    expect(unsafe.safety.safe).toBe(false);
    expect(unsafe.safety.flags).toContain('credential_request');
    expect(unsafe.safety.action).toBe('replaced');
    expect(unsafe.text).not.toMatch(/OTP|password/i);

    await expect(generateWhatsAppCopilot({ intent: 'unknown' as never })).rejects.toThrow(
      BusinessValidationError,
    );
  });

  it('guards campaign sends on opt-in and passes regional languages through', async () => {
    const blocked = await generateWhatsAppCopilot({
      intent: 'campaign',
      optedIn: false,
      campaignId: 'diwali-2026',
      context: { headline: 'Diwali sale', offer: '20% off' },
      language: 'hi',
    });
    expect(blocked.text).toBe('');
    expect(blocked.safety).toEqual({
      safe: false,
      flags: ['opt_in_required'],
      action: 'replaced',
    });
    expect(blocked.optIn).toEqual({
      required: true,
      optedIn: false,
      allowed: false,
      campaignId: 'diwali-2026',
    });

    const allowed = await generateWhatsAppCopilot({
      intent: 'campaign',
      optedIn: true,
      campaignId: 'diwali-2026',
      context: { headline: 'Diwali sale', offer: '20% off' },
      language: 'mr',
    });
    expect(allowed.optIn.allowed).toBe(true);
    expect(allowed.safety.safe).toBe(true);
    expect(allowed.text.length).toBeGreaterThan(0);

    const unconfirmed = await generateWhatsAppCopilot({
      intent: 'campaign',
      context: { headline: 'Loyalty offer' },
      language: 'te',
    });
    expect(unconfirmed.optIn).toEqual({
      required: true,
      optedIn: null,
      allowed: true,
      campaignId: null,
    });

    const order = await generateWhatsAppCopilot({
      intent: 'order_status',
      language: 'te',
      context: { orderId: 'ORD-11', status: 'delivered' },
    });
    expect(order.language).toBe('te');
    expect(order.optIn.required).toBe(false);
    expect(order.text).toContain('ORD-11');
    expect(order.text).toContain('delivered');
  });
});

describe('G2 Bharat Billing', () => {
  it('calculates intra-state CGST/SGST and inter-state IGST', () => {
    const intra = calculateGst({
      lineItems: [{ description: 'Rice', hsn: '1006', qty: 2, rate: 100, gstRate: 5 }],
      sellerState: 'Maharashtra',
      buyerState: 'Maharashtra',
    });
    expect(intra.interState).toBe(false);
    expect(intra).toMatchObject({
      subtotal: 200,
      cgst: 5,
      sgst: 5,
      igst: 0,
      totalGst: 10,
      grandTotal: 210,
    });

    const inter = calculateGst({
      lineItems: [{ description: 'Service', qty: 1, rate: 1000, gstRate: 18 }],
      sellerState: 'Maharashtra',
      buyerState: 'Karnataka',
    });
    expect(inter.interState).toBe(true);
    expect(inter).toMatchObject({ cgst: 0, sgst: 0, igst: 180, grandTotal: 1180 });
    expect(isInterState('maharashtra', 'Maharashtra ')).toBe(false);
    expect(isInterState('Delhi', 'Haryana')).toBe(true);
  });

  it('validates amounts, rates, GSTIN and line items', () => {
    expect(() => calculateGst({ lineItems: [] })).toThrow(BusinessValidationError);
    expect(() => calculateGst({ lineItems: [{ description: 'Bad', qty: 0, rate: 10 }] })).toThrow(
      BusinessValidationError,
    );
    expect(() =>
      calculateGst({ lineItems: [{ description: 'Bad', qty: 1, rate: 10, gstRate: 120 }] }),
    ).toThrow(BusinessValidationError);
    expect(() =>
      buildInvoice({ customerName: 'Ravi', lineItems: [], customerGstin: 'BAD' }),
    ).toThrow(BusinessValidationError);
    expect(isValidGstin('27ABCDE1234F1Z0')).toBe(true);
    expect(isValidGstin('27ABCDE1234F1Z')).toBe(false);
    expect(isValidGstin('27ABCDE1234F1Z5')).toBe(false); // wrong checksum
    expect(isValidGstin('00ABCDE1234F1Z1')).toBe(false); // invalid state code
    expect(computeGstinChecksum('27ABCDE1234F1Z')).toBe('0');
    expect(gstinStateCode('27ABCDE1234F1Z0')).toBe('27');
    expect(isInterState('MH', 'Maharashtra')).toBe(false);
    expect(isInterState('DL', 'HR')).toBe(true);
  });

  it('uses IST calendar month for numbering and default invoice dates', () => {
    const utcBoundary = new Date('2026-12-31T20:00:00.000Z'); // 2027-01-01 01:30 IST
    expect(indiaDateIso(utcBoundary)).toBe('2027-01-01');
    expect(generateInvoiceNumber('invoice', [], utcBoundary)).toBe('INV-202701-0001');
    expect(
      generateInvoiceNumber('invoice', ['INV-202701-0004'], new Date('2026-12-31T18:29:00.000Z')),
    ).toBe('INV-202612-0001');
    const invoice = buildInvoice(
      {
        customerName: 'Ravi',
        lineItems: [{ description: 'Service', qty: 1, rate: 100, gstRate: 18 }],
      },
      { now: utcBoundary },
    );
    expect(invoice.date).toBe('2027-01-01');
    expect(invoice.invoiceNumber).toBe('INV-202701-0001');
  });

  it('builds credit/debit notes, HSN summary, B2C rate aggregates and GSTR exports', () => {
    const b2b = baseInvoice({
      invoiceNumber: 'INV-202612-0001',
      date: '2026-12-20',
      customerGstin: '27ABCDE1234F1Z0',
      customerState: 'Maharashtra',
      sellerState: 'Maharashtra',
      sellerGstin: '27ABCDE1234F1Z0',
      interState: false,
      cgst: 90,
      sgst: 90,
      igst: 0,
      lineItems: [
        {
          description: 'Service',
          hsn: '9983',
          qty: 1,
          rate: 1000,
          gstRate: 18,
          taxable: 1000,
          gst: 180,
          cgst: 90,
          sgst: 90,
          igst: 0,
          total: 1180,
        },
      ],
    });
    const b2c = baseInvoice({
      invoiceNumber: 'INV-202612-0002',
      date: '2026-12-21',
      customerName: 'Sita',
      customerGstin: '',
      customerState: 'Karnataka',
      sellerState: 'Maharashtra',
      interState: true,
      cgst: 0,
      sgst: 0,
      igst: 180,
    });
    expect(() =>
      buildInvoice({
        docType: 'credit_note',
        customerName: 'Ravi',
        lineItems: [{ description: 'Return', qty: 1, rate: 100, gstRate: 18 }],
      }),
    ).toThrow(BusinessValidationError);
    const credit = buildInvoice(
      {
        docType: 'credit_note',
        originalInvoiceNumber: 'INV-202612-0001',
        originalInvoiceDate: '2026-12-20',
        reason: 'Rate difference',
        customerName: 'Ravi',
        customerGstin: '27ABCDE1234F1Z0',
        sellerState: 'Maharashtra',
        customerState: 'Maharashtra',
        lineItems: [{ description: 'Return', hsn: '9983', qty: 1, rate: 100, gstRate: 18 }],
      },
      { now: NOW },
    );
    expect(credit.invoiceNumber).toBe('CN-202612-0001');
    expect(credit.originalInvoiceNumber).toBe('INV-202612-0001');
    expect(credit.reason).toBe('Rate difference');

    const hsn = buildHsnSummary([b2b, b2c, credit]);
    const hsn9983 = hsn.find((row) => row.hsn === '9983')!;
    expect(hsn9983.taxable).toBe(1900);
    expect(hsn9983.totalGst).toBe(342);

    const b2cRates = buildB2cRateSummary([b2b, b2c]);
    expect(b2cRates).toHaveLength(1);
    expect(b2cRates[0]).toMatchObject({
      rate: 18,
      supplyType: 'INTER',
      taxable: 1000,
      igst: 180,
    });

    const gstr1 = buildGstr1Json([b2b, b2c, credit], { gstin: '27ABCDE1234F1Z0' });
    expect(gstr1.fp).toBe('122026');
    expect(gstr1.b2b).toHaveLength(1);
    expect(gstr1.b2b[0].ctin).toBe('27ABCDE1234F1Z0');
    expect(gstr1.b2b[0].inv[0].idt).toBe('20-12-2026');
    expect(gstr1.b2cs[0]).toMatchObject({ sply_ty: 'INTER', rt: 18, txval: 1000, iamt: 180 });
    expect(gstr1.hsn.data.length).toBe(1);
    expect(gstr1.cdnr[0].nt[0]).toMatchObject({
      ntty: 'C',
      inum: 'INV-202612-0001',
      idt: '20-12-2026',
    });

    const gstr3b = buildGstr3bSummary(
      [b2b, b2c, credit],
      [{ amount: 500, gstAmount: 90, cgst: 45, sgst: 45, igst: 0 }],
    );
    expect(gstr3b.outward).toMatchObject({
      invoiceCount: 3,
      taxableValue: 1900,
      cgst: 81,
      sgst: 81,
      igst: 180,
    });
    expect(gstr3b.itc).toMatchObject({ taxableValue: 410, cgst: 45, sgst: 45, igst: 0 });
    expect(gstr3b.netPayable).toEqual({ igst: 180, cgst: 36, sgst: 36, total: 252 });

    const einvoice = buildEInvoiceExport(b2b, { env: {} });
    expect(einvoice.configured).toBe(false);
    expect(einvoice.payload.TranDtls.SupTyp).toBe('B2B');
    expect(einvoice.payload.DocDtls.Dt).toBe('20-12-2026');
    expect(einvoice.payload.ItemList[0]).toMatchObject({ HsnCd: '9983', GstRt: 18 });
    expect(einvoice.qrData.DocNo).toBe('INV-202612-0001');
    const irpReady = buildEInvoiceExport(b2b, {
      env: { IRP_CLIENT_ID: 'id', IRP_CLIENT_SECRET: 'secret' },
    });
    expect(irpReady.configured).toBe(true);
  });

  it('generates sequential invoice numbers per doc type and month', () => {
    expect(generateInvoiceNumber('invoice', ['INV-202612-0001', 'INV-202611-0009'], NOW)).toBe(
      'INV-202612-0002',
    );
    expect(generateInvoiceNumber('quotation', [], NOW)).toBe('QUO-202612-0001');
    expect(generateInvoiceNumber('po', ['PO-202612-0004'], NOW)).toBe('PO-202612-0005');
  });

  it('builds an invoice with defaults, UPI QR, share text and status', () => {
    const invoice = buildInvoice(
      {
        customerName: 'Ravi',
        customerPhone: '9876543210',
        sellerName: 'Sharma Store',
        sellerState: 'Maharashtra',
        customerState: 'Karnataka',
        lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
      },
      { now: NOW },
    );
    expect(invoice.invoiceNumber).toBe('INV-202612-0001');
    expect(invoice.dueDate).toBe('2027-01-06');
    expect(invoice.status).toBe('draft');
    expect(invoice.balanceDue).toBe(1180);
    expect(invoice.igst).toBe(180);

    const decorated = decorateInvoice(invoice, { upiVpa: 'shop@upi', now: NOW });
    expect(decorated.upi).toMatchObject({ configured: true, mode: 'live', vpa: 'shop@upi' });
    expect(decorated.upi.upiUri).toContain('upi://pay?');
    expect(decorated.upi.upiUri).toContain('pa=shop%40upi');
    expect(decorated.upi.upiUri).toContain('am=1180.00');
    expect(decorated.whatsappShare.text).toContain('Invoice INV-202612-0001');
    expect(decorated.whatsappShare.text).toContain('Pay via UPI: upi://pay?');
    expect(decorated.whatsappShare.url).toContain('https://wa.me/919876543210');

    const mockUpi = buildUpiUri({ amount: 100, note: 'Test' });
    expect(mockUpi).toMatchObject({ configured: false, mode: 'mock', vpa: 'demo@upi' });
    expect(mockUpi.qrPayload).toBe(mockUpi.upiUri);

    const share = buildWhatsAppShare(invoice);
    expect(share.text).toContain('Total: ₹1,180.00');
  });

  it('records partial and settling payments with reconciliation', () => {
    const invoice = baseInvoice();
    const partial = applyPayment(
      invoice,
      { amount: 500, method: 'upi', reference: 'TXN1' },
      {
        now: NOW,
        id: 'pay-1',
      },
    );
    expect(partial.invoice).toMatchObject({
      amountPaid: 500,
      balanceDue: 680,
      status: 'partial',
    });
    expect(partial.reconciliation.status).toBe('partial');
    expect(partial.payment).toMatchObject({ id: 'pay-1', amount: 500, method: 'upi' });

    const settled = applyPayment(
      partial.invoice,
      { amount: 680, method: 'cash' },
      {
        now: NOW,
        id: 'pay-2',
      },
    );
    expect(settled.invoice).toMatchObject({ amountPaid: 1180, balanceDue: 0, status: 'paid' });
    expect(settled.reconciliation.status).toBe('settled');
    expect(settled.outstanding).toBe(0);

    expect(() => applyPayment(invoice, { amount: 5000 })).toThrow(BusinessValidationError);
    expect(() => applyPayment(invoice, { amount: 0 })).toThrow(BusinessValidationError);
    expect(() => applyPayment(settled.invoice, { amount: 10 })).toThrow(BusinessValidationError);
  });

  it('derives overdue status and builds GST/sales reports', () => {
    const paid = baseInvoice({
      invoiceNumber: 'INV-202612-0001',
      status: 'paid',
      amountPaid: 1180,
      balanceDue: 0,
    });
    const overdue = buildInvoice(
      {
        customerName: 'Sita',
        sellerState: 'Maharashtra',
        customerState: 'Maharashtra',
        dueDate: '2026-12-01',
        lineItems: [{ description: 'Rice', hsn: '1006', qty: 2, rate: 100, gstRate: 5 }],
      },
      { now: NOW },
    );
    overdue.status = 'sent';
    overdue.amountPaid = 100;
    overdue.balanceDue = 110;
    expect(computeInvoiceStatus(overdue, NOW)).toBe('overdue');
    expect(computeInvoiceStatus({ ...overdue, status: 'draft' }, NOW)).toBe('draft');

    const report = buildBusinessReport([paid, overdue], { now: NOW });
    expect(report.sales).toEqual({ total: 1390, taxable: 1200, gst: 190, count: 2 });
    expect(report.paid).toEqual({ total: 1280, count: 2 });
    expect(report.outstanding).toEqual({
      total: 110,
      count: 1,
      overdue: 110,
      overdueCount: 1,
    });
    expect(report.gstByRate.map((row) => row.rate)).toEqual([5, 18]);
    expect(report.gstByRate[0]).toMatchObject({ rate: 5, taxable: 200, totalGst: 10 });
    expect(report.statusBreakdown).toMatchObject({ paid: 1, overdue: 1 });
  });

  it('exports CSV and Tally/Zoho XML with escaping', () => {
    const invoice = baseInvoice({
      customerName: 'Ravi & Sons <Retail>',
      invoiceNumber: 'INV-202612-0001',
    });
    const csv = exportInvoiceCsv(invoice);
    expect(csv).toContain('"Invoice Number"');
    expect(csv).toContain('"INV-202612-0001"');
    expect(csv).toContain('"Service"');
    expect(csv).toContain('"1180"');

    const tally = exportInvoiceXml(invoice, { system: 'tally' });
    expect(tally).toContain('<ENVELOPE>');
    expect(tally).toContain('<VOUCHERNUMBER>INV-202612-0001</VOUCHERNUMBER>');
    expect(tally).toContain('Ravi &amp; Sons &lt;Retail&gt;');
    expect(tally).toContain('-1000.00');

    const zoho = exportInvoiceXml(invoice, { system: 'zoho' });
    expect(zoho).toContain('<Invoice>');
    expect(zoho).toContain('<InvoiceNumber>INV-202612-0001</InvoiceNumber>');
    expect(zoho).toContain('<Total>1180.00</Total>');
  });

  it('exports print-ready HTML with escaped fields and amount in words', () => {
    const invoice = baseInvoice({
      customerName: 'Ravi & Sons <Retail>',
      sellerName: 'Sharma "Store"',
      sellerGstin: '27ABCDE1234F1Z0',
      invoiceNumber: 'INV-202612-0001',
      notes: 'Pay <before> due date',
    });
    const html = exportInvoiceHtml(invoice);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Tax Invoice');
    expect(html).toContain('INV-202612-0001');
    expect(html).toContain('Ravi &amp; Sons &lt;Retail&gt;');
    expect(html).toContain('Sharma &quot;Store&quot;');
    expect(html).toContain('27ABCDE1234F1Z0');
    expect(html).toContain('IGST');
    expect(html).toContain('INR 1180.00');
    expect(html).toContain('One Thousand One Hundred Eighty Rupees Only');
    expect(html).toContain('Pay &lt;before&gt; due date');
    expect(html).not.toContain('<Retail>');

    expect(amountInWordsInr(0)).toBe('Zero Rupees Only');
    expect(amountInWordsInr(1180)).toBe('One Thousand One Hundred Eighty Rupees Only');
    expect(amountInWordsInr(1180.5)).toBe(
      'One Thousand One Hundred Eighty Rupees and Fifty Paise Only',
    );
    expect(amountInWordsInr(125000)).toBe('One Lakh Twenty Five Thousand Rupees Only');
    expect(amountInWordsInr(10000000)).toBe('One Crore Rupees Only');
  });

  it('exports GSTR summary and Tally-friendly accounting CSVs', () => {
    const intra = baseInvoice({
      invoiceNumber: 'INV-202612-0002',
      date: '2026-12-21',
      customerGstin: '27ABCDE1234F1Z0',
      customerState: 'Maharashtra',
      sellerState: 'Maharashtra',
      interState: false,
      cgst: 90,
      sgst: 90,
      igst: 0,
    });
    const inter = baseInvoice({
      invoiceNumber: 'INV-202612-0001',
      date: '2026-12-20',
      customerName: 'Ravi & Sons',
      customerGstin: '',
      interState: true,
      igst: 180,
      cgst: 0,
      sgst: 0,
    });
    const quotation = buildInvoice(
      {
        docType: 'quotation',
        customerName: 'Ravi',
        lineItems: [{ description: 'Quote', qty: 1, rate: 500 }],
      },
      { now: NOW },
    );
    const gstr = exportGstrCsv([intra, inter, quotation]);
    const gstrLines = gstr.split('\n');
    expect(gstrLines).toHaveLength(3);
    expect(gstrLines[0]).toContain('"Invoice Number"');
    expect(gstrLines[0]).toContain('"CGST"');
    expect(gstrLines[0]).toContain('"IGST"');
    expect(gstrLines[1]).toContain('"INV-202612-0001"');
    expect(gstrLines[1]).toContain('"B2C"');
    expect(gstrLines[1]).toContain('"180.00"');
    expect(gstrLines[2]).toContain('"INV-202612-0002"');
    expect(gstrLines[2]).toContain('"B2B"');
    expect(gstrLines[2]).toContain('"27ABCDE1234F1Z0"');
    expect(gstrLines[2]).toContain('"90.00"');
    expect(gstrLines[2]).toContain('"1180.00"');

    const accounting = exportAccountingCsv({
      invoices: [intra],
      expenses: [
        {
          date: '2026-12-10',
          vendor: 'Airtel',
          category: 'Utilities',
          amount: 500,
          gstAmount: 90,
          paymentMode: 'upi',
          note: 'Broadband',
          invoiceNumber: 'AIR-1',
          gstin: '',
        },
      ],
    });
    const accountingLines = accounting.split('\n');
    expect(accountingLines).toHaveLength(3);
    expect(accountingLines[0]).toContain('"Voucher Type"');
    expect(accountingLines[0]).toContain('"Party Ledger"');
    expect(accountingLines[1]).toContain('"2026-12-10"');
    expect(accountingLines[1]).toContain('"Purchase"');
    expect(accountingLines[1]).toContain('"Airtel"');
    expect(accountingLines[1]).toContain('"410.00"');
    expect(accountingLines[1]).toContain('"90.00"');
    expect(accountingLines[1]).toContain('"500.00"');
    expect(accountingLines[2]).toContain('"Sales"');
    expect(accountingLines[2]).toContain('"INV-202612-0002"');
  });
});

describe('G3 Udhaar / Credit Ledger', () => {
  const customer = { id: 'c1', name: 'Ravi', phone: '9876543210' };
  const entries: UdhaarEntryData[] = [
    {
      id: 'e1',
      customerId: 'c1',
      type: 'credit',
      amount: 1000,
      note: '',
      dueAt: '2026-09-01',
      date: '2026-09-01',
      createdAt: '2026-09-01T00:00:00.000Z',
    },
    {
      id: 'e2',
      customerId: 'c1',
      type: 'credit',
      amount: 500,
      note: '',
      dueAt: '2026-11-15',
      date: '2026-11-15',
      createdAt: '2026-11-15T00:00:00.000Z',
    },
    {
      id: 'e3',
      customerId: 'c1',
      type: 'payment',
      amount: 400,
      note: '',
      dueAt: '',
      date: '2026-12-01',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'e4',
      customerId: 'c1',
      type: 'credit',
      amount: 300,
      note: '',
      dueAt: '2026-12-15',
      date: '2026-12-15',
      createdAt: '2026-12-15T00:00:00.000Z',
    },
  ];

  it('computes running balances, FIFO aging buckets and totals', () => {
    const ledger = computeLedger(customer, entries, { now: NOW });
    expect(ledger.balance).toBe(1400);
    expect(ledger.totalCredit).toBe(1800);
    expect(ledger.totalPaid).toBe(400);
    expect(ledger.entries.map((entry) => entry.runningBalance)).toEqual([1000, 1500, 1100, 1400]);
    expect(ledger.aging).toEqual({
      '0-30': 300,
      '31-60': 500,
      '61-90': 0,
      '90+': 600,
      total: 1400,
    });
    expect(ledger.oldestDueDate).toBe('2026-09-01');
  });

  it('validates entries and builds localized reminders with UPI link', () => {
    expect(() =>
      buildUdhaarEntry({ customerId: 'c1', type: 'credit', amount: 0 }, { now: NOW }),
    ).toThrow(BusinessValidationError);
    expect(() =>
      buildUdhaarEntry({ customerId: 'c1', type: 'other' as never, amount: 10 }, { now: NOW }),
    ).toThrow(BusinessValidationError);
    const entry = buildUdhaarEntry(
      { customerId: 'c1', type: 'credit', amount: '250.5', dueAt: '2026-12-30' },
      { now: NOW },
    );
    expect(entry).toMatchObject({ amount: 250.5, dueAt: '2026-12-30', date: '2026-12-22' });

    const hindi = buildReminderMessage({
      customerName: 'Ravi',
      businessName: 'Sharma Store',
      amount: 1400,
      dueDate: '2026-09-01',
      upiUri: 'upi://pay?pa=shop%40upi&am=1400.00',
      language: 'hi',
    });
    expect(hindi.language).toBe('hi');
    expect(hindi.text).toContain('₹1,400.00');
    expect(hindi.text).toContain('2026-09-01');
    expect(hindi.text).toContain('upi://pay?pa=shop%40upi');
    expect(hindi.text).toContain('बकाया राशि');

    const hinglish = buildReminderMessage({
      customerName: 'Ravi',
      amount: 500,
      language: 'hinglish',
    });
    expect(hinglish.text).toContain('Baki rakam');
    expect(() => buildReminderMessage({ customerName: 'Ravi', amount: 0 })).toThrow(
      BusinessValidationError,
    );
  });

  it('summarizes ledgers and aggregate aging', () => {
    const summary = summarizeUdhaar(
      [customer, { id: 'c2', name: 'Sita' }],
      [
        ...entries,
        {
          id: 'e5',
          customerId: 'c2',
          type: 'credit',
          amount: 200,
          note: '',
          dueAt: '2026-12-10',
          date: '2026-12-10',
          createdAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      { now: NOW },
    );
    expect(summary.ledgers).toHaveLength(2);
    expect(summary.totalOutstanding).toBe(1600);
    expect(summary.aging).toEqual({
      '0-30': 500,
      '31-60': 500,
      '61-90': 0,
      '90+': 600,
      total: 1600,
    });
    expect(summary.agingBuckets).toEqual([
      { bucket: '0-30', amount: 500, customers: 2 },
      { bucket: '31-60', amount: 500, customers: 1 },
      { bucket: '61-90', amount: 0, customers: 0 },
      { bucket: '90+', amount: 600, customers: 1 },
    ]);
  });
});

describe('G4 Bill OCR, Expenses & Cashflow', () => {
  it('parses vendor, date, amount, GSTIN, invoice number and GST from bill text', () => {
    const bill = parseBillText(BILL_TEXT);
    expect(bill).toMatchObject({
      vendor: 'Sharma Kirana Store',
      date: '2026-12-21',
      amount: 525,
      gstAmount: 25,
      gstin: '27ABCDE1234F1Z0',
      invoiceNumber: 'INV-204',
      category: 'Food & Dining',
      confidence: 1,
    });
    expect(bill.fieldsFound).toEqual(
      expect.arrayContaining(['vendor', 'date', 'amount', 'gstin', 'invoiceNumber']),
    );

    const cgstBill = parseBillText(`Metro Office Supplies
GSTIN 07ABCDE1234F1Z2
Bill No: B-77
Date: 2026-12-05
Printer paper 2000
CGST 9% 180
SGST 9% 180
Total: 2360`);
    expect(cgstBill).toMatchObject({
      vendor: 'Metro Office Supplies',
      date: '2026-12-05',
      amount: 2360,
      gstAmount: 360,
      gstin: '07ABCDE1234F1Z2',
      invoiceNumber: 'B-77',
      category: 'Office & Supplies',
    });

    const noAmount = parseBillText('Random note without any numbers');
    expect(noAmount.amount).toBeNull();
    expect(() => parseBillText('   ')).toThrow(BusinessValidationError);
  });

  it('validates expenses and creates them from bills', () => {
    expect(() => buildExpense({ vendor: 'Airtel', amount: 0 })).toThrow(BusinessValidationError);
    expect(() => buildExpense({ vendor: 'Airtel', amount: 100, gstAmount: 120 })).toThrow(
      BusinessValidationError,
    );
    expect(() => buildExpense({ vendor: 'Airtel', amount: 100, paymentMode: 'crypto' })).toThrow(
      BusinessValidationError,
    );

    const bill = parseBillText(BILL_TEXT);
    const expense = buildExpense(
      {
        vendor: bill.vendor,
        date: bill.date ?? undefined,
        amount: bill.amount ?? 0,
        gstAmount: bill.gstAmount,
        category: bill.category,
        source: 'bill_ocr',
        invoiceNumber: bill.invoiceNumber ?? '',
        gstin: bill.gstin ?? '',
        confidence: bill.confidence,
      },
      { now: NOW },
    );
    expect(expense).toMatchObject({
      vendor: 'Sharma Kirana Store',
      amount: 525,
      gstAmount: 25,
      source: 'bill_ocr',
      date: '2026-12-21',
    });
  });

  it('uses deterministic mock OCR mode and calls the provider when configured', async () => {
    const mock = createOcrAdapter({});
    expect(mock).toMatchObject({ configured: false, mode: 'mock' });
    await expect(mock.extractText({ imageBase64: 'abc' })).resolves.toEqual({
      text: '',
      configured: false,
      mode: 'mock',
    });

    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'Extracted bill text' }),
    });
    const live = createOcrAdapter({
      url: 'https://ocr.example/extract',
      apiKey: 'secret',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(live).toMatchObject({ configured: true, mode: 'live' });
    const extracted = await live.extractText({ imageBase64: 'abc', fileName: 'bill.png' });
    expect(extracted).toEqual({
      text: 'Extracted bill text',
      configured: true,
      mode: 'live',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://ocr.example/extract',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
      }),
    );

    const failing = createOcrAdapter({
      url: 'https://ocr.example/extract',
      fetchImpl: jest.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch,
    });
    await expect(failing.extractText({ imageBase64: 'abc' })).rejects.toThrow(
      'OCR provider failed',
    );
  });

  it('summarizes cashflow, monthly trend, categories and GST input/output', () => {
    const paidInvoice = baseInvoice({
      status: 'paid',
      amountPaid: 1180,
      balanceDue: 0,
      date: '2026-11-10',
      payments: [
        {
          id: 'p1',
          amount: 1180,
          method: 'upi',
          reference: '',
          date: '2026-11-10',
          recordedAt: '2026-11-10T00:00:00.000Z',
        },
      ],
    });
    const partialInvoice = baseInvoice({
      invoiceNumber: 'INV-202612-0002',
      status: 'partial',
      amountPaid: 500,
      balanceDue: 680,
      date: '2026-12-05',
      payments: [
        {
          id: 'p2',
          amount: 500,
          method: 'cash',
          reference: '',
          date: '2026-12-10',
          recordedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });
    const quotation = buildInvoice(
      {
        docType: 'quotation',
        customerName: 'Ravi',
        lineItems: [{ description: 'Quote', qty: 1, rate: 5000 }],
      },
      { now: NOW },
    );
    const summary = summarizeCashflow(
      {
        invoices: [paidInvoice, partialInvoice, quotation],
        expenses: [
          {
            date: '2026-12-01',
            vendor: 'Cafe',
            category: 'Food & Dining',
            amount: 200,
            gstAmount: 20,
            paymentMode: 'cash',
            note: '',
            source: 'manual',
            invoiceNumber: '',
            gstin: '',
            confidence: 1,
          },
          {
            date: '2026-12-15',
            vendor: 'Fuel',
            category: 'Fuel & Transport',
            amount: 100,
            gstAmount: 10,
            paymentMode: 'upi',
            note: '',
            source: 'manual',
            invoiceNumber: '',
            gstin: '',
            confidence: 1,
          },
        ],
      },
      { now: NOW, months: 3 },
    );
    expect(summary).toMatchObject({
      income: 1680,
      expenses: 300,
      net: 1380,
      invoiceCount: 2,
      expenseCount: 2,
    });
    expect(summary.monthlyTrend.map((row) => row.month)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(summary.monthlyTrend[1]).toMatchObject({ income: 1180, expenses: 0, net: 1180 });
    expect(summary.monthlyTrend[2]).toMatchObject({ income: 500, expenses: 300, net: 200 });
    expect(summary.categoryBreakdown[0]).toEqual({
      category: 'Food & Dining',
      amount: 200,
      count: 1,
    });
    expect(summary.gst).toEqual({ output: 360, input: 30, netPayable: 330 });
  });
});

interface MockResponse {
  res: Response;
  statusCode: number;
  body: Record<string, unknown> | undefined;
  headers: Record<string, string>;
  sent: unknown;
  ended: boolean;
}

function mockResponse(): MockResponse {
  const state: MockResponse = {
    res: undefined as unknown as Response,
    statusCode: 200,
    body: undefined,
    headers: {},
    sent: undefined,
    ended: false,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(value: Record<string, unknown>) {
      state.body = value;
      return res;
    },
    send(value: unknown) {
      state.sent = value;
      return res;
    },
    setHeader(key: string, value: string) {
      state.headers[key] = value;
      return res;
    },
    end() {
      state.ended = true;
      return res;
    },
    on() {
      return res;
    },
  };
  state.res = res as unknown as Response;
  return state;
}

function serverRequest(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: USER_ID },
    params: {},
    body: {},
    query: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function createFakeStore(): { store: BusinessStore; records: Map<string, IndiaRecordLike[]> } {
  let counter = 0;
  const records = new Map<string, IndiaRecordLike[]>();
  const nextId = (): string => (++counter).toString(16).padStart(24, '0');
  const store: BusinessStore = {
    async createIndiaRecord(_userId, kind, data) {
      const record: IndiaRecordLike = {
        id: nextId(),
        data: { ...data },
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      };
      const list = records.get(kind) ?? [];
      list.unshift(record);
      records.set(kind, list);
      return record;
    },
    async listIndiaRecords(_userId, kind, options = {}) {
      let list = [...(records.get(kind) ?? [])];
      for (const [key, value] of Object.entries(options.filter ?? {})) {
        if (value !== undefined) {
          list = list.filter((record) => record.data[key] === value);
        }
      }
      return list.slice(0, options.limit ?? 50);
    },
    async getIndiaRecord(_userId, kind, id) {
      return (records.get(kind) ?? []).find((record) => record.id === id) ?? null;
    },
    async updateIndiaRecord(_userId, kind, id, patch) {
      const record = (records.get(kind) ?? []).find((entry) => entry.id === id);
      if (!record) {
        return null;
      }
      record.data = { ...record.data, ...patch };
      record.updatedAt = NOW.toISOString();
      return record;
    },
    async deleteIndiaRecord(_userId, kind, id) {
      const list = records.get(kind) ?? [];
      const index = list.findIndex((record) => record.id === id);
      if (index < 0) {
        return false;
      }
      list.splice(index, 1);
      return true;
    },
  };
  return { store, records };
}

describe('createBusinessHandlers', () => {
  it('rejects unauthenticated requests', async () => {
    const { store } = createFakeStore();
    const handlers = createBusinessHandlers({ store, now: () => NOW });
    const res = mockResponse();
    await handlers.listInvoices(serverRequest({ user: undefined }), res.res);
    expect(res.statusCode).toBe(401);
  });

  it('runs billing CRUD, payments, export and reports end to end', async () => {
    const { store } = createFakeStore();
    let gen = 0;
    const handlers = createBusinessHandlers({
      store,
      upiVpa: 'shop@upi',
      businessName: 'Sharma Store',
      now: () => NOW,
      generateId: () => `gen-${++gen}`,
    });

    const badCustomer = mockResponse();
    await handlers.createCustomer(
      serverRequest({ body: { name: 'Ravi', gstin: 'BAD' } }),
      badCustomer.res,
    );
    expect(badCustomer.statusCode).toBe(400);

    const customerRes = mockResponse();
    await handlers.createCustomer(
      serverRequest({
        body: {
          name: 'Ravi',
          phone: '9876543210',
          state: 'Karnataka',
          gstin: '29ABCDE1234F1ZW',
        },
      }),
      customerRes.res,
    );
    expect(customerRes.statusCode).toBe(201);
    const customerId = (customerRes.body?.customer as Record<string, unknown>).id as string;

    const invoiceRes = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerId,
          sellerName: 'Sharma Store',
          sellerState: 'Maharashtra',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
      }),
      invoiceRes.res,
    );
    expect(invoiceRes.statusCode).toBe(201);
    const invoice = invoiceRes.body?.invoice as Record<string, unknown>;
    expect(invoice).toMatchObject({
      invoiceNumber: 'INV-202612-0001',
      customerName: 'Ravi',
      customerState: 'Karnataka',
      interState: true,
      grandTotal: 1180,
      status: 'draft',
    });
    expect((invoice.upi as Record<string, unknown>).upiUri).toContain('pa=shop%40upi');
    expect((invoice.whatsappShare as Record<string, unknown>).text).toContain(
      'Invoice INV-202612-0001',
    );
    const invoiceId = invoice.id as string;

    const duplicateRes = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          invoiceNumber: 'INV-202612-0001',
          customerName: 'Ravi',
          lineItems: [{ description: 'Service', qty: 1, rate: 100 }],
        },
      }),
      duplicateRes.res,
    );
    expect(duplicateRes.statusCode).toBe(409);

    const patchRes = mockResponse();
    await handlers.updateInvoice(
      serverRequest({ params: { id: invoiceId }, body: { status: 'sent', notes: 'Thanks' } }),
      patchRes.res,
    );
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.body?.invoice).toMatchObject({ status: 'sent', notes: 'Thanks' });

    const paymentRes = mockResponse();
    await handlers.recordPayment(
      serverRequest({
        params: { id: invoiceId },
        body: { amount: 500, method: 'upi', reference: 'TXN1' },
      }),
      paymentRes.res,
    );
    expect(paymentRes.statusCode).toBe(200);
    expect(paymentRes.body?.invoice).toMatchObject({
      amountPaid: 500,
      balanceDue: 680,
      status: 'partial',
    });
    expect(paymentRes.body?.reconciliation).toMatchObject({
      status: 'partial',
      outstanding: 680,
    });

    const overpayRes = mockResponse();
    await handlers.recordPayment(
      serverRequest({ params: { id: invoiceId }, body: { amount: 5000 } }),
      overpayRes.res,
    );
    expect(overpayRes.statusCode).toBe(400);

    const settleRes = mockResponse();
    await handlers.recordPayment(
      serverRequest({ params: { id: invoiceId }, body: { amount: 680, method: 'cash' } }),
      settleRes.res,
    );
    expect(settleRes.statusCode).toBe(200);
    expect(settleRes.body?.invoice).toMatchObject({
      amountPaid: 1180,
      balanceDue: 0,
      status: 'paid',
    });

    const csvRes = mockResponse();
    await handlers.exportInvoice(
      serverRequest({ params: { id: invoiceId }, query: { format: 'csv' } }),
      csvRes.res,
    );
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['Content-Type']).toContain('text/csv');
    expect(String(csvRes.sent)).toContain('"INV-202612-0001"');

    const xmlRes = mockResponse();
    await handlers.exportInvoice(
      serverRequest({ params: { id: invoiceId }, query: { format: 'xml', system: 'zoho' } }),
      xmlRes.res,
    );
    expect(xmlRes.statusCode).toBe(200);
    expect(String(xmlRes.sent)).toContain('<Invoice>');

    const htmlRes = mockResponse();
    await handlers.exportInvoice(
      serverRequest({ params: { id: invoiceId }, query: { format: 'html' } }),
      htmlRes.res,
    );
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.headers['Content-Type']).toContain('text/html');
    expect(htmlRes.headers['Content-Disposition']).toContain(
      'inline; filename="INV-202612-0001.html"',
    );
    expect(String(htmlRes.sent)).toContain('<!doctype html>');
    expect(String(htmlRes.sent)).toContain('One Thousand One Hundred Eighty Rupees Only');

    const badFormatRes = mockResponse();
    await handlers.exportInvoice(
      serverRequest({ params: { id: invoiceId }, query: { format: 'pdf' } }),
      badFormatRes.res,
    );
    expect(badFormatRes.statusCode).toBe(400);

    const gstCsvRes = mockResponse();
    await handlers.exportGstCsv(
      serverRequest({ query: { from: '2026-12-01', to: '2026-12-31' } }),
      gstCsvRes.res,
    );
    expect(gstCsvRes.statusCode).toBe(200);
    expect(gstCsvRes.headers['Content-Type']).toContain('text/csv');
    expect(gstCsvRes.headers['Content-Disposition']).toContain('gstr-summary.csv');
    expect(String(gstCsvRes.sent)).toContain('"INV-202612-0001"');
    expect(String(gstCsvRes.sent)).toContain('"B2B"');

    const emptyGstRes = mockResponse();
    await handlers.exportGstCsv(serverRequest({ query: { from: '2027-01-01' } }), emptyGstRes.res);
    expect(emptyGstRes.statusCode).toBe(200);
    expect(String(emptyGstRes.sent).split('\n')).toHaveLength(1);

    const accountingRes = mockResponse();
    await handlers.exportAccountingCsv(serverRequest(), accountingRes.res);
    expect(accountingRes.statusCode).toBe(200);
    expect(accountingRes.headers['Content-Type']).toContain('text/csv');
    expect(accountingRes.headers['Content-Disposition']).toContain('accounting-export.csv');
    expect(String(accountingRes.sent)).toContain('"Voucher Type"');
    expect(String(accountingRes.sent)).toContain('"Sales"');
    expect(String(accountingRes.sent)).toContain('"INV-202612-0001"');

    const reportRes = mockResponse();
    await handlers.getReports(serverRequest(), reportRes.res);
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.body?.report).toMatchObject({
      sales: { total: 1180, count: 1 },
      paid: { total: 1180, count: 1 },
      outstanding: { total: 0, count: 0 },
    });

    const listRes = mockResponse();
    await handlers.listInvoices(
      serverRequest({ query: { status: 'paid', docType: 'invoice' } }),
      listRes.res,
    );
    expect(listRes.body?.invoices).toHaveLength(1);

    const missingRes = mockResponse();
    await handlers.getInvoice(
      serverRequest({ params: { id: 'ffffffffffffffffffffffff' } }),
      missingRes.res,
    );
    expect(missingRes.statusCode).toBe(404);
  });

  it('runs udhaar entries, payments, ledger and localized reminders', async () => {
    const { store } = createFakeStore();
    const handlers = createBusinessHandlers({
      store,
      upiVpa: 'shop@upi',
      businessName: 'Sharma Store',
      now: () => NOW,
    });

    const customerRes = mockResponse();
    await handlers.createCustomer(
      serverRequest({ body: { name: 'Sita', phone: '9876543211' } }),
      customerRes.res,
    );
    const customerId = (customerRes.body?.customer as Record<string, unknown>).id as string;

    const creditRes = mockResponse();
    await handlers.createUdhaarEntry(
      serverRequest({
        body: { customerId, type: 'credit', amount: 1000, dueAt: '2026-10-01' },
      }),
      creditRes.res,
    );
    expect(creditRes.statusCode).toBe(201);
    expect((creditRes.body?.ledger as Record<string, unknown>).balance).toBe(1000);

    const paymentRes = mockResponse();
    await handlers.createUdhaarEntry(
      serverRequest({ body: { customerId, type: 'payment', amount: 400 } }),
      paymentRes.res,
    );
    expect(paymentRes.statusCode).toBe(201);
    expect((paymentRes.body?.ledger as Record<string, unknown>).balance).toBe(600);

    const overpayRes = mockResponse();
    await handlers.createUdhaarEntry(
      serverRequest({ body: { customerId, type: 'payment', amount: 700 } }),
      overpayRes.res,
    );
    expect(overpayRes.statusCode).toBe(400);

    const reminderRes = mockResponse();
    await handlers.generateReminders(
      serverRequest({ body: { customerId, language: 'hinglish' } }),
      reminderRes.res,
    );
    expect(reminderRes.statusCode).toBe(200);
    const reminder = reminderRes.body?.reminder as Record<string, unknown>;
    expect(reminder.text).toContain('₹600.00');
    expect(reminder.text).toContain('2026-10-01');
    expect(reminder.text).toContain('Baki rakam');
    expect(reminder.text).toContain('upi://pay?');
    expect((reminder.upi as Record<string, unknown>).configured).toBe(true);

    const ledgerRes = mockResponse();
    await handlers.listUdhaar(serverRequest(), ledgerRes.res);
    expect(ledgerRes.statusCode).toBe(200);
    expect(ledgerRes.body?.totalOutstanding).toBe(600);
    expect(ledgerRes.body?.ledgers).toHaveLength(1);
    expect(ledgerRes.body?.agingBuckets).toEqual([
      { bucket: '0-30', amount: 0, customers: 0 },
      { bucket: '31-60', amount: 0, customers: 0 },
      { bucket: '61-90', amount: 600, customers: 1 },
      { bucket: '90+', amount: 0, customers: 0 },
    ]);
    const ledger = (ledgerRes.body?.ledgers as Record<string, unknown>[])[0];
    const upi = ledger.upi as Record<string, unknown>;
    expect(upi.configured).toBe(true);
    expect(upi.upiUri).toContain('pa=shop%40upi');
    expect(upi.upiUri).toContain('am=600.00');
    expect(upi.upiUri).toContain('pn=Sharma+Store');
  });

  it('creates expenses from manual input and bill OCR, then reports cashflow', async () => {
    const { store } = createFakeStore();
    const mockOcr: OcrAdapter = {
      configured: false,
      mode: 'mock',
      extractText: jest.fn().mockResolvedValue({ text: '', configured: false, mode: 'mock' }),
    };
    const handlers = createBusinessHandlers({
      store,
      ocr: mockOcr,
      now: () => NOW,
    });

    const manualRes = mockResponse();
    await handlers.createExpense(
      serverRequest({
        body: {
          vendor: 'Airtel',
          category: 'Utilities',
          amount: 500,
          gstAmount: 90,
          paymentMode: 'upi',
          date: '2026-12-10',
        },
      }),
      manualRes.res,
    );
    expect(manualRes.statusCode).toBe(201);
    expect(manualRes.body?.expense).toMatchObject({
      vendor: 'Airtel',
      source: 'manual',
      amount: 500,
    });

    const billRes = mockResponse();
    await handlers.createExpenseFromBill(serverRequest({ body: { text: BILL_TEXT } }), billRes.res);
    expect(billRes.statusCode).toBe(201);
    expect(billRes.body?.expense).toMatchObject({
      vendor: 'Sharma Kirana Store',
      amount: 525,
      gstAmount: 25,
      source: 'bill_ocr',
      invoiceNumber: 'INV-204',
    });

    const noOcrRes = mockResponse();
    await handlers.createExpenseFromBill(
      serverRequest({ body: { imageBase64: 'abc' } }),
      noOcrRes.res,
    );
    expect(noOcrRes.statusCode).toBe(422);
    expect(noOcrRes.body).toMatchObject({ configured: false, mode: 'mock' });

    const liveHandlers = createBusinessHandlers({
      store,
      now: () => NOW,
      ocr: {
        configured: true,
        mode: 'live',
        extractText: jest.fn().mockResolvedValue({
          text: BILL_TEXT,
          configured: true,
          mode: 'live',
        }),
      },
    });
    const liveRes = mockResponse();
    await liveHandlers.createExpenseFromBill(
      serverRequest({ body: { imageBase64: 'abc', fileName: 'bill.png' } }),
      liveRes.res,
    );
    expect(liveRes.statusCode).toBe(201);
    expect(liveRes.body?.ocr).toEqual({ configured: true, mode: 'live' });

    const badBillRes = mockResponse();
    await handlers.createExpenseFromBill(
      serverRequest({ body: { text: 'No numbers here at all' } }),
      badBillRes.res,
    );
    expect(badBillRes.statusCode).toBe(422);

    const listRes = mockResponse();
    await handlers.listExpenses(serverRequest({ query: { category: 'utilities' } }), listRes.res);
    expect(listRes.body?.expenses).toHaveLength(1);

    const cashflowRes = mockResponse();
    await handlers.getCashflow(serverRequest({ query: { months: '3' } }), cashflowRes.res);
    expect(cashflowRes.statusCode).toBe(200);
    expect(cashflowRes.body?.cashflow).toMatchObject({
      income: 0,
      expenses: 1550,
      net: -1550,
      expenseCount: 3,
      gst: { output: 0, input: 140, netPayable: -140 },
    });
  });

  it('fails closed for OCR in production when not configured and records GST split expenses', async () => {
    const prodAdapter = createOcrAdapter({ env: { NODE_ENV: 'production' } });
    expect(prodAdapter).toMatchObject({ configured: false, mode: 'unconfigured' });
    await expect(prodAdapter.extractText({ imageBase64: 'abc' })).resolves.toEqual({
      text: '',
      configured: false,
      mode: 'unconfigured',
    });

    const { store } = createFakeStore();
    const prodHandlers = createBusinessHandlers({
      store,
      env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const ocrRes = mockResponse();
    await prodHandlers.createExpenseFromBill(
      serverRequest({ body: { imageBase64: 'abc' } }),
      ocrRes.res,
    );
    expect(ocrRes.statusCode).toBe(503);
    expect(ocrRes.body).toMatchObject({ code: 'ocr_not_configured', mode: 'unconfigured' });

    const intra = buildExpense({ vendor: 'Airtel', amount: 500, gstAmount: 90 });
    expect(intra).toMatchObject({ cgst: 45, sgst: 45, igst: 0 });
    const inter = buildExpense({
      vendor: 'Airtel',
      amount: 500,
      gstAmount: 90,
      interState: true,
    });
    expect(inter).toMatchObject({ cgst: 0, sgst: 0, igst: 90 });
    expect(() =>
      buildExpense({ vendor: 'Airtel', amount: 500, gstAmount: 90, cgst: 10, sgst: 10, igst: 0 }),
    ).toThrow(BusinessValidationError);
    const explicit = buildExpense({
      vendor: 'Airtel',
      amount: 500,
      gstAmount: 90,
      cgst: 20,
      sgst: 20,
      igst: 50,
      gstin: '27ABCDE1234F1Z0',
    });
    expect(explicit).toMatchObject({ cgst: 20, sgst: 20, igst: 50, gstin: '27ABCDE1234F1Z0' });

    const accounting = exportAccountingCsv({
      invoices: [],
      expenses: [
        {
          date: '2026-12-10',
          vendor: 'Airtel',
          amount: 500,
          gstAmount: 90,
          cgst: 20,
          sgst: 20,
          igst: 50,
        },
      ],
    });
    expect(accounting).toContain('"20.00","20.00","50.00","90.00"');
  });

  it('enforces campaign consent store and production default deny for the business copilot', async () => {
    const denied = await generateWhatsAppCopilot(
      { intent: 'campaign', context: { headline: 'Sale' } },
      { requireOptIn: true },
    );
    expect(denied.optIn.allowed).toBe(false);
    expect(denied.text).toBe('');

    const { store } = createFakeStore();
    const prodHandlers = createBusinessHandlers({
      store,
      env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const deniedRes = mockResponse();
    await prodHandlers.whatsappCopilot(
      serverRequest({ body: { intent: 'campaign', context: { headline: 'Sale' } } }),
      deniedRes.res,
    );
    expect(deniedRes.statusCode).toBe(200);
    expect(deniedRes.body?.text).toBe('');
    expect(deniedRes.body?.consent).toMatchObject({
      required: true,
      source: 'default',
      allowed: false,
    });

    const recordRes = mockResponse();
    await prodHandlers.recordConsent(
      serverRequest({ body: { phone: '9876543210', optedIn: true, campaignId: 'diwali' } }),
      recordRes.res,
    );
    expect(recordRes.statusCode).toBe(201);
    const listRes = mockResponse();
    await prodHandlers.listConsents(serverRequest(), listRes.res);
    expect(listRes.body?.consents).toHaveLength(1);

    const allowedRes = mockResponse();
    await prodHandlers.whatsappCopilot(
      serverRequest({
        body: { intent: 'campaign', campaignId: 'diwali', context: { headline: 'Sale' } },
      }),
      allowedRes.res,
    );
    expect(allowedRes.body?.text).not.toBe('');
    expect(allowedRes.body?.consent).toMatchObject({
      required: true,
      source: 'store',
      optedIn: true,
      allowed: true,
    });

    const optOutRes = mockResponse();
    await prodHandlers.recordConsent(
      serverRequest({ body: { phone: '9876543210', optedIn: false, campaignId: 'diwali' } }),
      optOutRes.res,
    );
    // newest consent record wins when store returns newest-first
    const explicitDeny = mockResponse();
    await prodHandlers.whatsappCopilot(
      serverRequest({
        body: { intent: 'campaign', optedIn: false, context: { headline: 'Sale' } },
      }),
      explicitDeny.res,
    );
    expect(explicitDeny.body?.text).toBe('');
    expect(explicitDeny.body?.consent).toMatchObject({ source: 'request', allowed: false });
  });

  it('exposes GSTR JSON, e-invoice export and env-gated accounting sync handlers', async () => {
    const { store } = createFakeStore();
    const handlers = createBusinessHandlers({
      store,
      env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const createRes = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          sellerGstin: '27ABCDE1234F1Z0',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
      }),
      createRes.res,
    );
    expect(createRes.statusCode).toBe(201);
    const invoiceId = (createRes.body?.invoice as Record<string, unknown>).id as string;

    const gstr1Res = mockResponse();
    await handlers.exportGstr1Json(serverRequest({ query: { period: '122026' } }), gstr1Res.res);
    expect(gstr1Res.headers['Content-Type']).toContain('application/json');
    expect(JSON.parse(String(gstr1Res.sent)).fp).toBe('122026');

    const gstr3bRes = mockResponse();
    await handlers.exportGstr3bJson(serverRequest(), gstr3bRes.res);
    expect(JSON.parse(String(gstr3bRes.sent)).outward.invoiceCount).toBe(1);

    const einvoiceRes = mockResponse();
    await handlers.exportInvoice(
      serverRequest({ params: { id: invoiceId }, query: { format: 'einvoice' } }),
      einvoiceRes.res,
    );
    expect(JSON.parse(String(einvoiceRes.sent)).payload.DocDtls.No).toContain('INV-');
    expect(JSON.parse(String(einvoiceRes.sent)).irp.status).toBe('not_submitted');

    const unconfigured = mockResponse();
    await handlers.syncInvoiceAccounting(
      serverRequest({ params: { id: invoiceId } }),
      unconfigured.res,
    );
    expect(unconfigured.statusCode).toBe(503);
    expect(unconfigured.body?.code).toBe('accounting_sync_not_configured');
  });
});

describe('accounting sync adapter', () => {
  it('resolves config and fails closed when missing env', async () => {
    const empty = resolveAccountingSyncConfig({} as NodeJS.ProcessEnv);
    expect(empty.configured).toBe(false);
    expect(empty.missing).toEqual(
      expect.arrayContaining(['ACCOUNTING_SYNC_PROVIDER', 'TALLY_SYNC_URL']),
    );
    const adapter = createAccountingSyncAdapter({ env: {} as NodeJS.ProcessEnv });
    const invoice = baseInvoice();
    await expect(adapter.syncInvoice(invoice)).rejects.toBeInstanceOf(AccountingSyncError);
    await expect(adapter.syncInvoice(invoice)).rejects.toMatchObject({ status: 503 });

    const zohoMissing = resolveAccountingSyncConfig({
      ACCOUNTING_SYNC_PROVIDER: 'zoho',
      ZOHO_BOOKS_API_URL: 'https://zoho.example/books/v3',
    } as NodeJS.ProcessEnv);
    expect(zohoMissing.configured).toBe(false);
    expect(zohoMissing.missing).toEqual(
      expect.arrayContaining(['ZOHO_BOOKS_ACCESS_TOKEN', 'ZOHO_BOOKS_ORGANIZATION_ID']),
    );
  });

  it('pushes Tally XML and Zoho JSON when configured and maps provider failures', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ reference: 'ref-1' }) });
    const tally = createAccountingSyncAdapter({
      env: {
        ACCOUNTING_SYNC_PROVIDER: 'tally',
        TALLY_SYNC_URL: 'https://tally.example/import',
        TALLY_SYNC_TOKEN: 'tok',
      } as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(tally.configured).toBe(true);
    const invoice = baseInvoice();
    const result = await tally.syncInvoice(invoice);
    expect(result).toMatchObject({ ok: true, provider: 'tally', reference: 'ref-1' });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://tally.example/import',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );

    const zohoFetch = jest
      .fn()
      .mockResolvedValue({ ok: true, status: 201, json: async () => ({ invoice_id: 'Z-1' }) });
    const zoho = createAccountingSyncAdapter({
      env: {
        ACCOUNTING_SYNC_PROVIDER: 'zoho',
        ZOHO_BOOKS_API_URL: 'https://zoho.example/books/v3/',
        ZOHO_BOOKS_ACCESS_TOKEN: 'ztok',
        ZOHO_BOOKS_ORGANIZATION_ID: 'org1',
      } as NodeJS.ProcessEnv,
      fetchImpl: zohoFetch as unknown as typeof fetch,
    });
    const zohoResult = await zoho.syncInvoice(invoice);
    expect(zohoResult).toMatchObject({ provider: 'zoho', reference: 'Z-1' });
    expect(zohoFetch).toHaveBeenCalledWith(
      'https://zoho.example/books/v3/invoices',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Zoho-oauthtoken ztok',
          'X-Zoho-Organization-Id': 'org1',
        }),
      }),
    );

    const failing = createAccountingSyncAdapter({
      env: {
        ACCOUNTING_SYNC_PROVIDER: 'tally',
        TALLY_SYNC_URL: 'https://tally.example/import',
      } as NodeJS.ProcessEnv,
      fetchImpl: jest.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch,
    });
    await expect(failing.syncInvoice(invoice)).rejects.toMatchObject({ status: 502 });
  });

  it('retries transient sync failures, then dead-letters exhausted jobs', async () => {
    const invoice = baseInvoice();
    let calls = 0;
    const flaky = {
      provider: 'tally' as const,
      syncInvoice: jest.fn(async () => {
        calls += 1;
        if (calls < 3) {
          throw new AccountingSyncError(502, 'accounting_sync_failed', 'upstream down');
        }
        return { ok: true as const, provider: 'tally' as const, reference: 'ref-ok', status: 200 };
      }),
    };
    const retried = await syncInvoiceWithRetry(flaky, invoice, {
      maxAttempts: 3,
      baseDelayMs: 0,
      sleep: async () => undefined,
    });
    expect(retried).toMatchObject({ ok: true, attempts: 3, reference: 'ref-ok' });
    expect(flaky.syncInvoice).toHaveBeenCalledTimes(3);

    const alwaysFailing = {
      provider: 'zoho' as const,
      syncInvoice: jest.fn(async () => {
        throw new AccountingSyncError(502, 'accounting_sync_failed', 'still down');
      }),
    };
    const queue = createAccountingSyncQueue({
      adapter: alwaysFailing,
      maxAttempts: 2,
      baseDelayMs: 0,
      sleep: async () => undefined,
      now: () => NOW,
      generateId: () => 'job-1',
    });
    queue.enqueue(invoice);
    const processed = await queue.processNext();
    expect(processed.status).toBe('dead_letter');
    expect(processed.status === 'dead_letter' && processed.deadLetter).toMatchObject({
      id: 'job-1',
      invoiceNumber: invoice.invoiceNumber,
      provider: 'zoho',
      code: 'accounting_sync_failed',
      attempts: 2,
    });
    expect(queue.pending()).toEqual([]);
    expect(queue.deadLetters()).toHaveLength(1);
    await expect(queue.processNext()).resolves.toEqual({ status: 'empty' });

    const unconfigured = createAccountingSyncAdapter({ env: {} as NodeJS.ProcessEnv });
    await expect(
      syncInvoiceWithRetry(unconfigured, invoice, {
        maxAttempts: 3,
        baseDelayMs: 0,
        sleep: async () => undefined,
      }),
    ).rejects.toMatchObject({ status: 503, code: 'accounting_sync_not_configured', attempts: 1 });
  });

  it('verifies accounting webhook HMAC signatures and fails closed without a secret', async () => {
    const secret = 'whsec-test';
    const body = JSON.stringify({ provider: 'tally', event: 'invoice.synced' });
    const signature = signHmacPayload(body, secret);
    expect(verifyAccountingWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyAccountingWebhookSignature(body, `sha256=${signature}`, secret)).toBe(true);
    expect(verifyAccountingWebhookSignature(`${body} `, signature, secret)).toBe(false);
    expect(verifyAccountingWebhookSignature(body, signature, '')).toBe(false);

    const { store } = createFakeStore();
    const unconfigured = createBusinessHandlers({
      store,
      env: {} as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const missing = mockResponse();
    await unconfigured.accountingWebhook(
      serverRequest({ body: { provider: 'tally' }, rawBody: body }),
      missing.res,
    );
    expect(missing.statusCode).toBe(503);
    expect(missing.body?.code).toBe('accounting_webhook_not_configured');

    const handlers = createBusinessHandlers({
      store,
      env: { ACCOUNTING_WEBHOOK_SECRET: secret } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const bad = mockResponse();
    await handlers.accountingWebhook(
      serverRequest({
        body: { provider: 'tally' },
        rawBody: body,
        headers: { 'x-baanzon-signature': 'deadbeef' },
      }),
      bad.res,
    );
    expect(bad.statusCode).toBe(401);
    expect(bad.body?.code).toBe('invalid_signature');

    const good = mockResponse();
    await handlers.accountingWebhook(
      serverRequest({
        body: { provider: 'tally', event: 'invoice.synced' },
        rawBody: body,
        headers: { 'x-baanzon-signature': signature },
      }),
      good.res,
    );
    expect(good.statusCode).toBe(200);
    expect(good.body).toMatchObject({ ok: true, received: true, provider: 'tally' });
  });

  it('mutates the invoice ledger on inbound webhook once per eventId', async () => {
    const secret = 'whsec-ledger';
    const { store, records } = createFakeStore();
    const handlers = createBusinessHandlers({
      store,
      env: { ACCOUNTING_WEBHOOK_SECRET: secret } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const created = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
      }),
      created.res,
    );
    const invoiceId = (created.body?.invoice as Record<string, unknown>).id as string;
    const payload = {
      eventId: 'evt-1',
      userId: USER_ID,
      provider: 'tally',
      event: 'invoice.payment',
      invoiceId,
      amount: 500,
      method: 'upi',
      reference: 'UTR1',
    };
    const raw = JSON.stringify(payload);
    const signature = signHmacPayload(raw, secret);
    const first = mockResponse();
    await handlers.accountingWebhook(
      serverRequest({
        body: payload,
        rawBody: raw,
        headers: { 'x-baanzon-signature': signature },
      }),
      first.res,
    );
    expect(first.statusCode).toBe(200);
    expect(first.body).toMatchObject({
      ok: true,
      mutation: { invoiceId, action: 'payment', amount: 500, outstanding: 680 },
    });
    expect(records.get('india_invoice')?.[0].data).toMatchObject({
      status: 'partial',
      amountPaid: 500,
      balanceDue: 680,
    });

    const duplicate = mockResponse();
    await handlers.accountingWebhook(
      serverRequest({
        body: payload,
        rawBody: raw,
        headers: { 'x-baanzon-signature': signature },
      }),
      duplicate.res,
    );
    expect(duplicate.body).toMatchObject({ received: true, duplicate: true });
    expect(records.get('india_invoice')?.[0].data.amountPaid).toBe(500);
  });

  it('uses the injected atomic seller-wide invoice sequence', async () => {
    const { store } = createFakeStore();
    const nextInvoiceNumber = jest.fn(async () => 'INV-202612-0007');
    const handlers = createBusinessHandlers({
      store,
      nextInvoiceNumber,
      now: () => NOW,
    });
    const res = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
      }),
      res.res,
    );
    expect(res.statusCode).toBe(201);
    expect(nextInvoiceNumber).toHaveBeenCalledWith({
      docType: 'invoice',
      userId: USER_ID,
      now: NOW,
    });
    expect((res.body?.invoice as Record<string, unknown>).invoiceNumber).toBe('INV-202612-0007');
  });

  it('rejects HMAC e-invoice signing in production unless explicitly allowed', async () => {
    const env = {
      NODE_ENV: 'production',
      IRP_ENDPOINT: 'https://irp.example/einvoice',
      IRP_CLIENT_ID: 'client',
      IRP_CLIENT_SECRET: 'secret',
      IRP_GSTIN: '27ABCDE1234F1Z0',
      IRP_SIGNING_KEY: 'irp-signing-key',
    } as NodeJS.ProcessEnv;
    const blocked = createEInvoiceAdapter({ env });
    await expect(blocked.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 503,
      code: 'einvoice_hmac_signer_forbidden',
    });
  });
});

describe('e-invoice IRP submission seam', () => {
  it('fails closed without IRP config and never fabricates an IRN', async () => {
    const config = resolveEInvoiceConfig({ NODE_ENV: 'production' } as NodeJS.ProcessEnv);
    expect(config.configured).toBe(false);
    expect(config.missing).toEqual(
      expect.arrayContaining([
        'IRP_ENDPOINT',
        'IRP_CLIENT_ID',
        'IRP_CLIENT_SECRET',
        'IRP_GSTIN',
        'IRP_SIGNING_KEY',
      ]),
    );
    const adapter = createEInvoiceAdapter({ env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv });
    expect(adapter.configured).toBe(false);
    await expect(adapter.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 503,
      code: 'einvoice_not_configured',
    });

    const { store } = createFakeStore();
    const handlers = createBusinessHandlers({
      store,
      env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv,
      now: () => NOW,
    });
    const created = mockResponse();
    await handlers.createInvoice(
      serverRequest({
        body: {
          customerName: 'Ravi',
          sellerState: 'Maharashtra',
          customerState: 'Maharashtra',
          lineItems: [{ description: 'Service', hsn: '9983', qty: 1, rate: 1000, gstRate: 18 }],
        },
      }),
      created.res,
    );
    const invoiceId = (created.body?.invoice as Record<string, unknown>).id as string;
    const submitted = mockResponse();
    await handlers.submitEInvoice(serverRequest({ params: { id: invoiceId } }), submitted.res);
    expect(submitted.statusCode).toBe(503);
    expect(submitted.body?.code).toBe('einvoice_not_configured');
  });

  it('requires a signing hook even when IRP transport config exists', async () => {
    const env = {
      NODE_ENV: 'production',
      IRP_ENDPOINT: 'https://irp.example/einvoice',
      IRP_CLIENT_ID: 'client',
      IRP_CLIENT_SECRET: 'secret',
      IRP_GSTIN: '27ABCDE1234F1Z0',
    } as NodeJS.ProcessEnv;
    const adapter = createEInvoiceAdapter({ env });
    expect(adapter.configured).toBe(false);
    expect(adapter.missing).toContain('IRP_SIGNING_KEY');
    await expect(adapter.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 503,
      code: 'einvoice_not_configured',
    });
  });

  it('signs the payload, submits it to the IRP endpoint and verifies the signature', async () => {
    const env = {
      NODE_ENV: 'production',
      IRP_ENDPOINT: 'https://irp.example/einvoice',
      IRP_CLIENT_ID: 'client',
      IRP_CLIENT_SECRET: 'secret',
      IRP_GSTIN: '27ABCDE1234F1Z0',
      IRP_SIGNING_KEY: 'irp-signing-key',
      EINVOICE_ALLOW_HMAC_SIGNER: 'true',
    } as NodeJS.ProcessEnv;
    const fetchImpl = jest.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({
        Irn: 'IRN-123',
        AckNo: 'ACK-1',
        AckDt: '2026-12-22',
        SignedQRCode: 'qr-payload',
      }),
    }));
    const adapter = createEInvoiceAdapter({
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(adapter.configured).toBe(true);
    const invoice = baseInvoice({
      sellerGstin: '27ABCDE1234F1Z0',
    });
    const result = await adapter.submitInvoice(invoice);
    expect(result).toMatchObject({
      ok: true,
      status: 'submitted',
      irn: 'IRN-123',
      ackNo: 'ACK-1',
      signedQrCode: 'qr-payload',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://irp.example/einvoice',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-IRP-Client-Id': 'client',
          'X-IRP-GSTIN': '27ABCDE1234F1Z0',
          Authorization: 'Bearer secret',
        }),
      }),
    );
    const sent = JSON.parse(String((fetchImpl.mock.calls[0] as [string, RequestInit])[1].body));
    expect(JSON.parse(sent.payload).DocDtls.No).toBe(invoice.invoiceNumber);
    expect(verifyEInvoiceSignature(sent.payload, sent.signature, 'irp-signing-key')).toBe(true);
    expect(verifyEInvoiceSignature(sent.payload, 'tampered', 'irp-signing-key')).toBe(false);

    const customSigner = createEInvoiceAdapter({
      env: { ...env, IRP_SIGNING_KEY: '' } as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      signer: { sign: async () => 'dsc-signature' },
    });
    expect(customSigner.configured).toBe(true);
    const customResult = await customSigner.submitInvoice(invoice);
    expect(customResult.signature).toBe('dsc-signature');
  });

  it('maps signing and IRP failures explicitly', async () => {
    const env = {
      IRP_ENDPOINT: 'https://irp.example/einvoice',
      IRP_CLIENT_ID: 'client',
      IRP_CLIENT_SECRET: 'secret',
      IRP_GSTIN: '27ABCDE1234F1Z0',
      IRP_SIGNING_KEY: 'irp-signing-key',
    } as NodeJS.ProcessEnv;
    const signerFails = createEInvoiceAdapter({
      env,
      signer: {
        sign: async () => {
          throw new Error('hsm unavailable');
        },
      },
    });
    await expect(signerFails.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 502,
      code: 'einvoice_signing_failed',
    });

    const noIrn = createEInvoiceAdapter({
      env,
      fetchImpl: jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ Status: 'ok' }),
      })) as unknown as typeof fetch,
    });
    await expect(noIrn.submitInvoice(baseInvoice())).rejects.toBeInstanceOf(EInvoiceError);
    await expect(noIrn.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 502,
      code: 'einvoice_submission_failed',
    });

    const down = createEInvoiceAdapter({
      env,
      fetchImpl: jest.fn(async () => {
        throw new Error('network');
      }) as unknown as typeof fetch,
    });
    await expect(down.submitInvoice(baseInvoice())).rejects.toMatchObject({
      status: 502,
      code: 'einvoice_submission_failed',
    });
  });
});
