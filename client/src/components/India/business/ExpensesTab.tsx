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

export default function ExpensesTab() {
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
      setFormError('Vendor and a positive amount are required.');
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
      setBillError('Paste bill or invoice text first.');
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
        <Stat label="Income" value={formatInr(cashflow.income)} />
        <Stat label="Expenses" value={formatInr(cashflow.expenses)} />
        <Stat label="Net cashflow" value={formatInr(cashflow.net)} />
        <Stat label="Net GST payable" value={formatInr(gst.netPayable)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Add expense">
          <form className="space-y-3" onSubmit={handleCreate} noValidate>
            <TextField label="Vendor" value={vendor} onChange={setVendor} required />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Category" value={category} onChange={setCategory} />
              <TextField
                label="Amount (₹)"
                type="number"
                value={amount}
                onChange={setAmount}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="GST amount (₹)"
                type="number"
                value={gstAmount}
                onChange={setGstAmount}
              />
              <TextField label="Date" type="date" value={date} onChange={setDate} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label="Payment mode"
                value={paymentMode}
                onChange={setPaymentMode}
                options={[
                  { value: 'cash', label: 'Cash' },
                  { value: 'upi', label: 'UPI' },
                  { value: 'card', label: 'Card' },
                  { value: 'bank_transfer', label: 'Bank transfer' },
                  { value: 'cheque', label: 'Cheque' },
                  { value: 'other', label: 'Other' },
                ]}
              />
              <TextField label="Note" value={note} onChange={setNote} />
            </div>
            <ErrorAlert message={formError} />
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Add expense'}
            </Button>
          </form>
        </Card>

        <Card title="Add expense from bill">
          <form className="space-y-3" onSubmit={handleFromBill} noValidate>
            <TextAreaField
              label="Bill text"
              value={billText}
              onChange={setBillText}
              rows={6}
              placeholder="Paste bill text with vendor, date, GSTIN and amount."
            />
            <ErrorAlert message={billError} />
            <Button type="submit" disabled={extracting}>
              {extracting ? 'Extracting…' : 'Extract from bill'}
            </Button>
          </form>
          {billResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <Notice variant="success">Expense created from bill.</Notice>
              <DataView data={billResult} />
            </div>
          ) : null}
        </Card>

        <Card title="P&L and cashflow">
          {Object.keys(cashflow).length === 0 ? (
            <p className="text-sm text-text-secondary">
              Cashflow summary will appear once you add data.
            </p>
          ) : (
            <DataView data={cashflow} />
          )}
        </Card>
      </div>

      <Card title="Expenses">
        {loading && expenses.length === 0 ? (
          <p className="text-sm text-text-secondary">Loading expenses…</p>
        ) : expenses.length === 0 ? (
          <p className="text-sm text-text-secondary">No expenses recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">GST</th>
                  <th className="py-2 pr-3">Mode</th>
                  <th className="py-2 pr-3">Source</th>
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
                    <td className="py-2 pr-3">{str(expense.source, 'manual')}</td>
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
