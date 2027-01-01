/**
 * Plan-level GST invoices for Dodo and Play purchases. Best-effort: a missing
 * India record store (tests / partial deployments) or invoice failure must
 * never fail the entitlement grant that already succeeded.
 */
const mongoose = require('mongoose');

const INDIA_PLAN_INVOICE_KIND = 'india_plan_invoice';

function indiaStore() {
  try {
    if (mongoose.connection?.readyState !== 1) return null;
    const db = require('~/models');
    if (typeof db.listIndiaRecords !== 'function' || typeof db.createIndiaRecord !== 'function') {
      return null;
    }
    return db;
  } catch {
    return null;
  }
}

async function recordPlanInvoice({
  userId,
  planId,
  planName,
  amountInr,
  referenceId,
  subscriptionId,
  now,
}) {
  if (!userId || !planId || !(Number(amountInr) > 0)) return null;
  const db = indiaStore();
  if (!db) return null;
  try {
    const { generateIndiaPlanInvoice } = require('@librechat/api');
    if (typeof generateIndiaPlanInvoice !== 'function') return null;
    const result = await generateIndiaPlanInvoice({
      db,
      userId: String(userId),
      planId: String(planId),
      planName: planName || String(planId),
      amountInr: Number(amountInr),
      referenceId: referenceId || null,
      subscriptionId: subscriptionId || null,
      sellerGstin: process.env.SELLER_GSTIN || undefined,
      buyerGstin: process.env.BUYER_GSTIN || undefined,
      now: now || new Date(),
    });
    return result?.invoice || null;
  } catch {
    return null;
  }
}

async function listUserPlanInvoices(userId) {
  const db = indiaStore();
  if (!db || !userId) return [];
  try {
    const records = await db.listIndiaRecords(String(userId), INDIA_PLAN_INVOICE_KIND, {
      limit: 200,
    });
    return records.map((record) => ({ id: record.id, ...(record.data || {}) }));
  } catch {
    return [];
  }
}

async function getPlanInvoice(userId, id) {
  const db = indiaStore();
  if (!db || !userId || !id) return null;
  try {
    if (typeof db.getIndiaRecord === 'function') {
      const record = await db.getIndiaRecord(String(userId), INDIA_PLAN_INVOICE_KIND, String(id));
      if (record) return { id: record.id, ...(record.data || {}) };
    }
  } catch {
    return null;
  }
  const all = await listUserPlanInvoices(userId);
  return all.find((row) => String(row.id) === String(id)) || null;
}

function planInvoiceReference(source, externalId) {
  return `${source}:${externalId}`;
}

module.exports = {
  INDIA_PLAN_INVOICE_KIND,
  recordPlanInvoice,
  listUserPlanInvoices,
  getPlanInvoice,
  planInvoiceReference,
};
