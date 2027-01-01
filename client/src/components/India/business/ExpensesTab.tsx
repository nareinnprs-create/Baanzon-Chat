import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  Stat,
  TextAreaField,
  TextField,
  asRec,
  errMsg,
  formatInr,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  type Rec,
} from '../student/shared';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { useLocalize } from '~/hooks';

export default function ExpensesTab() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [gstAmount, setGstAmount] = useState('');
  const [date, setDate] = useState('');
  const [paymentMode, setPaymentMode] = useState('cash');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [billText, setBillText] = useState('');
  const [billError, setBillError] = useState<string | null>(null);
  const [billResult, setBillResult] = useState<Rec | null>(null);
  const [extracting, setExtracting] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const [expensesRes, cashflowRes] = await Promise.all([
      india.get('/business/expenses'),
      india.get('/business/cashflow').catch(() => null),
    ]);
    const cashflowRaw = cashflowRes ? unwrapResult(cashflowRes) : {};
    return {
      expenses: listOf<Rec>(expensesRes, 'expenses'),
      cashflow: asRec(asRec(cashflowRaw).cashflow ?? cashflowRaw),
    };
  }, []);

  const expenses = useMemo(() => data?.expenses ?? [], [data]);
  const cashflow = data?.cashflow ?? {};
  const gst = asRec(cashflow.gst);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!vendor.trim() || num(amount, 0) <= 0) {
      setFormError(
        l(
          'com_ui_india_business_vendor_amount_required',
          'Vendor and a positive amount are required.',
        ),
      );
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await india.post('/business/expenses', {
        vendor: vendor.trim(),
        amount: num(amount, 0),
        ...(category.trim() ? { category: category.trim() } : {}),
        ...(gstAmount.trim() ? { gstAmount: num(gstAmount, 0) } : {}),
        ...(date ? { date } : {}),
        paymentMode,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setVendor('');
      setCategory('');
      setAmount('');
      setGstAmount('');
      setDate('');
      setNote('');
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFromBill = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!billText.trim()) {
      setBillError(
        l('com_ui_india_business_paste_bill_first', 'Paste bill or invoice text first.'),
      );
      return;
    }
    setExtracting(true);
    setBillError(null);
    setBillResult(null);
    try {
      const res = await india.post('/business/expenses/from-bill', { text: billText.trim() });
      setBillResult(asRec(unwrapResult(res)));
      setBillText('');
      reload();
    } catch (err) {
      setBillError(errMsg(err));
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorAlert message={error} />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat
          label={l('com_ui_india_business_income', 'Income')}
          value={formatInr(cashflow.income)}
        />
        <Stat
          label={l('com_ui_india_business_expenses', 'Expenses')}
          value={formatInr(cashflow.expenses)}
        />
        <Stat
          label={l('com_ui_india_business_net_cashflow', 'Net cashflow')}
          value={formatInr(cashflow.net)}
        />
        <Stat
          label={l('com_ui_india_business_net_gst_payable', 'Net GST payable')}
          value={formatInr(gst.netPayable)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={l('com_ui_india_business_add_expense', 'Add expense')}>
          <form className="space-y-3" onSubmit={handleCreate} noValidate>
            <TextField
              label={l('com_ui_india_business_vendor_label', 'Vendor')}
              value={vendor}
              onChange={setVendor}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_business_category_label', 'Category')}
                value={category}
                onChange={setCategory}
              />
              <TextField
                label={l('com_ui_india_business_amount_label', 'Amount (₹)')}
                type="number"
                value={amount}
                onChange={setAmount}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_business_gst_amount_label', 'GST amount (₹)')}
                type="number"
                value={gstAmount}
                onChange={setGstAmount}
              />
              <TextField
                label={l('com_ui_india_business_date_label', 'Date')}
                type="date"
                value={date}
                onChange={setDate}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label={l('com_ui_india_business_payment_mode_label', 'Payment mode')}
                value={paymentMode}
                onChange={setPaymentMode}
                options={[
                  { value: 'cash', label: l('com_ui_india_business_payment_method_cash', 'Cash') },
                  { value: 'upi', label: l('com_ui_india_business_payment_method_upi', 'UPI') },
                  { value: 'card', label: l('com_ui_india_business_payment_method_card', 'Card') },
                  {
                    value: 'bank_transfer',
                    label: l('com_ui_india_business_payment_method_bank_transfer', 'Bank transfer'),
                  },
                  {
                    value: 'cheque',
                    label: l('com_ui_india_business_payment_method_cheque', 'Cheque'),
                  },
                  {
                    value: 'other',
                    label: l('com_ui_india_business_payment_method_other', 'Other'),
                  },
                ]}
              />
              <TextField
                label={l('com_ui_india_business_note_label', 'Note')}
                value={note}
                onChange={setNote}
              />
            </div>
            <ErrorAlert message={formError} />
            <Button type="submit" disabled={saving}>
              {saving
                ? l('com_ui_india_business_saving', 'Saving…')
                : l('com_ui_india_business_add_expense', 'Add expense')}
            </Button>
          </form>
        </Card>

        <Card title={l('com_ui_india_business_add_expense_from_bill', 'Add expense from bill')}>
          <form className="space-y-3" onSubmit={handleFromBill} noValidate>
            <TextAreaField
              label={l('com_ui_india_business_bill_text_label', 'Bill text')}
              value={billText}
              onChange={setBillText}
              rows={6}
              placeholder={l(
                'com_ui_india_business_bill_text_placeholder',
                'Paste bill text with vendor, date, GSTIN and amount.',
              )}
            />
            <ErrorAlert message={billError} />
            <Button type="submit" disabled={extracting}>
              {extracting
                ? l('com_ui_india_business_extracting', 'Extracting…')
                : l('com_ui_india_business_extract_from_bill', 'Extract from bill')}
            </Button>
          </form>
          {billResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <Notice variant="success">
                {l('com_ui_india_business_expense_created_from_bill', 'Expense created from bill.')}
              </Notice>
              <DataView data={billResult} />
            </div>
          ) : null}
        </Card>

        <Card title={l('com_ui_india_business_pl_cashflow_title', 'P&L and cashflow')}>
          {Object.keys(cashflow).length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l(
                'com_ui_india_business_cashflow_empty',
                'Cashflow summary will appear once you add data.',
              )}
            </p>
          ) : (
            <DataView data={cashflow} />
          )}
        </Card>
      </div>

      <Card title={l('com_ui_india_business_expenses', 'Expenses')}>
        {loading && expenses.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_business_loading_expenses', 'Loading expenses…')}
          </p>
        ) : expenses.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_business_no_expenses', 'No expenses recorded yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                <tr>
                  <th className="py-2 pr-3">{l('com_ui_india_business_date_label', 'Date')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_business_vendor_label', 'Vendor')}</th>
                  <th className="py-2 pr-3">
                    {l('com_ui_india_business_category_label', 'Category')}
                  </th>
                  <th className="py-2 pr-3">
                    {l('com_ui_india_business_amount_header', 'Amount')}
                  </th>
                  <th className="py-2 pr-3">{l('com_ui_india_business_gst_header', 'GST')}</th>
                  <th className="py-2 pr-3">{l('com_ui_india_business_mode_header', 'Mode')}</th>
                  <th className="py-2 pr-3">
                    {l('com_ui_india_business_source_header', 'Source')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense, index) => (
                  <tr
                    key={str(expense.id, `exp-${index}`)}
                    className="border-b border-border-light last:border-0"
                  >
                    <td className="py-2 pr-3">{str(expense.date)}</td>
                    <td className="py-2 pr-3 font-medium text-text-primary">
                      {str(expense.vendor)}
                    </td>
                    <td className="py-2 pr-3">{str(expense.category)}</td>
                    <td className="py-2 pr-3">{formatInr(expense.amount)}</td>
                    <td className="py-2 pr-3">{formatInr(expense.gstAmount)}</td>
                    <td className="py-2 pr-3">{str(expense.paymentMode)}</td>
                    <td className="py-2 pr-3">
                      {str(expense.source, l('com_ui_india_business_source_manual', 'manual'))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
