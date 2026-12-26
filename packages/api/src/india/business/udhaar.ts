import {
  formatInr,
  getBusinessPhrases,
  resolveBusinessLanguage,
  type BusinessLanguage,
} from './language';
import { BusinessValidationError } from './types';
import { parseNumeric, round2 } from './billing';

export type UdhaarEntryType = 'credit' | 'payment';

export interface UdhaarEntryInput {
  customerId: string;
  type: UdhaarEntryType;
  amount: number | string;
  note?: string;
  dueAt?: string;
  date?: string;
}

export interface UdhaarEntryData {
  id?: string;
  customerId: string;
  type: UdhaarEntryType;
  amount: number;
  note: string;
  dueAt: string;
  date: string;
  createdAt: string;
}

export interface UdhaarCustomerLike {
  id: string;
  name?: string;
  phone?: string;
  [key: string]: unknown;
}

export interface UdhaarAging {
  '0-30': number;
  '31-60': number;
  '61-90': number;
  '90+': number;
  total: number;
}

export interface UdhaarLedger {
  customerId: string;
  customerName: string;
  phone: string;
  balance: number;
  totalCredit: number;
  totalPaid: number;
  entries: Array<UdhaarEntryData & { runningBalance: number }>;
  aging: UdhaarAging;
  oldestDueDate: string | null;
}

export type UdhaarAgingBucketKey = '0-30' | '31-60' | '61-90' | '90+';

export interface UdhaarAgingBucket {
  bucket: UdhaarAgingBucketKey;
  amount: number;
  customers: number;
}

export interface UdhaarSummary {
  ledgers: UdhaarLedger[];
  totalOutstanding: number;
  aging: UdhaarAging;
  agingBuckets: UdhaarAgingBucket[];
}

const AGING_BUCKET_KEYS: UdhaarAgingBucketKey[] = ['0-30', '31-60', '61-90', '90+'];

const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeDateOnly(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BusinessValidationError(`${label} must be a valid date`);
  }
  const raw = value.trim();
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new BusinessValidationError(`${label} must be a valid date`);
  }
  return parsed.toISOString().slice(0, 10);
}

function parseDateMs(value: string): number {
  const raw = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00.000Z`).getTime();
  }
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? Date.now() : ms;
}

export function buildUdhaarEntry(
  input: UdhaarEntryInput,
  options: { now?: Date } = {},
): UdhaarEntryData {
  const now = options.now ?? new Date();
  const customerId = String(input?.customerId ?? '').trim();
  if (!customerId) {
    throw new BusinessValidationError('customerId is required');
  }
  if (input.type !== 'credit' && input.type !== 'payment') {
    throw new BusinessValidationError('type must be credit or payment');
  }
  const amountRaw = parseNumeric(input.amount);
  if (amountRaw === null || amountRaw <= 0) {
    throw new BusinessValidationError('amount must be greater than 0');
  }
  const date = input.date ? normalizeDateOnly(input.date, 'date') : now.toISOString().slice(0, 10);
  const dueAt = input.dueAt ? normalizeDateOnly(input.dueAt, 'dueAt') : '';
  return {
    customerId,
    type: input.type,
    amount: round2(amountRaw),
    note: String(input.note ?? '')
      .trim()
      .slice(0, 300),
    dueAt,
    date,
    createdAt: now.toISOString(),
  };
}

export function computeLedger(
  customer: UdhaarCustomerLike,
  entries: UdhaarEntryData[],
  options: { now?: Date } = {},
): UdhaarLedger {
  const now = options.now ?? new Date();
  const sorted = [...(entries ?? [])].sort((a, b) => {
    const keyA = `${a.date || a.createdAt || ''}|${a.createdAt || ''}|${a.id || ''}`;
    const keyB = `${b.date || b.createdAt || ''}|${b.createdAt || ''}|${b.id || ''}`;
    return keyA.localeCompare(keyB);
  });

  let running = 0;
  let totalCredit = 0;
  let totalPaid = 0;
  const lots: Array<{ remaining: number; dueAt: string }> = [];
  const ledgerEntries: Array<UdhaarEntryData & { runningBalance: number }> = [];

  for (const entry of sorted) {
    const amount = round2(Number(entry.amount) || 0);
    if (entry.type === 'credit') {
      running = round2(running + amount);
      totalCredit = round2(totalCredit + amount);
      lots.push({
        remaining: amount,
        dueAt: entry.dueAt || entry.date || entry.createdAt?.slice(0, 10) || '',
      });
    } else {
      running = round2(running - amount);
      totalPaid = round2(totalPaid + amount);
      let toApply = amount;
      for (const lot of lots) {
        if (toApply <= 0) {
          break;
        }
        if (lot.remaining <= 0) {
          continue;
        }
        const applied = Math.min(lot.remaining, toApply);
        lot.remaining = round2(lot.remaining - applied);
        toApply = round2(toApply - applied);
      }
    }
    ledgerEntries.push({ ...entry, amount, runningBalance: running });
  }

  const aging: UdhaarAging = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0, total: 0 };
  let oldestDueDate: string | null = null;
  for (const lot of lots) {
    if (lot.remaining <= 0) {
      continue;
    }
    const dueMs = parseDateMs(lot.dueAt || now.toISOString().slice(0, 10));
    const daysPastDue = Math.floor((now.getTime() - dueMs) / DAY_MS);
    const bucket =
      daysPastDue <= 30
        ? '0-30'
        : daysPastDue <= 60
          ? '31-60'
          : daysPastDue <= 90
            ? '61-90'
            : '90+';
    aging[bucket] = round2(aging[bucket] + lot.remaining);
    aging.total = round2(aging.total + lot.remaining);
    if (lot.dueAt && (oldestDueDate === null || lot.dueAt < oldestDueDate)) {
      oldestDueDate = lot.dueAt;
    }
  }

  return {
    customerId: customer.id,
    customerName: String(customer.name ?? '').trim() || 'Customer',
    phone: String(customer.phone ?? '').trim(),
    balance: round2(totalCredit - totalPaid),
    totalCredit,
    totalPaid,
    entries: ledgerEntries,
    aging,
    oldestDueDate,
  };
}

export function buildReminderMessage(input: {
  customerName: string;
  businessName?: string;
  amount: number | string;
  dueDate?: string;
  upiUri?: string;
  language?: string;
}): { language: BusinessLanguage; tone: 'polite'; text: string } {
  const customerName = String(input?.customerName ?? '').trim();
  if (!customerName) {
    throw new BusinessValidationError('customerName is required');
  }
  const amount = parseNumeric(input.amount);
  if (amount === null || amount <= 0) {
    throw new BusinessValidationError('Reminder amount must be greater than 0');
  }
  const language = resolveBusinessLanguage(input.language);
  const p = getBusinessPhrases(language);
  const businessName = String(input.businessName ?? '').trim();
  const lines = [
    `${p.greeting} ${customerName},`,
    `${p.reminderIntro}: ${p.reminderAmount} ₹${formatInr(amount)}${
      input.dueDate ? `, ${p.reminderDue}: ${input.dueDate}` : ''
    }.`,
  ];
  if (input.upiUri) {
    lines.push(`${p.reminderPay}: ${input.upiUri}`);
  }
  lines.push(`${p.reminderIgnore}.`);
  lines.push(`${p.closing}${businessName ? `, ${businessName}` : ''}`);
  return { language, tone: 'polite', text: lines.join('\n') };
}

export function summarizeUdhaar(
  customers: UdhaarCustomerLike[],
  entries: UdhaarEntryData[],
  options: { now?: Date } = {},
): UdhaarSummary {
  const grouped = new Map<string, UdhaarEntryData[]>();
  for (const entry of entries ?? []) {
    const key = String(entry.customerId ?? '');
    if (!key) {
      continue;
    }
    const list = grouped.get(key) ?? [];
    list.push(entry);
    grouped.set(key, list);
  }
  const known = new Set<string>();
  const ledgers: UdhaarLedger[] = [];
  for (const customer of customers ?? []) {
    known.add(customer.id);
    ledgers.push(computeLedger(customer, grouped.get(customer.id) ?? [], options));
  }
  for (const [customerId, customerEntries] of grouped.entries()) {
    if (known.has(customerId)) {
      continue;
    }
    ledgers.push(computeLedger({ id: customerId, name: 'Customer' }, customerEntries, options));
  }
  ledgers.sort((a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName));
  const aging: UdhaarAging = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0, total: 0 };
  const bucketCustomers: Record<UdhaarAgingBucketKey, number> = {
    '0-30': 0,
    '31-60': 0,
    '61-90': 0,
    '90+': 0,
  };
  let totalOutstanding = 0;
  for (const ledger of ledgers) {
    totalOutstanding = round2(totalOutstanding + ledger.balance);
    for (const bucket of AGING_BUCKET_KEYS) {
      aging[bucket] = round2(aging[bucket] + ledger.aging[bucket]);
      if (ledger.aging[bucket] > 0) {
        bucketCustomers[bucket] += 1;
      }
    }
    aging.total = round2(aging.total + ledger.aging.total);
  }
  const agingBuckets: UdhaarAgingBucket[] = AGING_BUCKET_KEYS.map((bucket) => ({
    bucket,
    amount: aging[bucket],
    customers: bucketCustomers[bucket],
  }));
  return { ledgers, totalOutstanding, aging, agingBuckets };
}
