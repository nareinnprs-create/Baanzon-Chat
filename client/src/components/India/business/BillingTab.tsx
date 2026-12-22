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
  downloadText,
  errMsg,
  formatInr,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  withQuery,
  type Rec,
} from '../student/shared';

interface ItemRow {
  description: string;
  qty: string;
  rate: string;
  gstRate: string;
}

const emptyItem: ItemRow = { description: '', qty: '1', rate: '', gstRate: '18' };

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

export default function BillingTab() {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerState, setCustomerState] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<ItemRow[]>([{ ...emptyItem }]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const [exportOutput, setExportOutput] = useState<{ format: string; content: string } | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(async () => {
    const [invoicesRes, reportsRes] = await Promise.all([
      india.get('/business/invoices'),
      india.get('/business/reports').catch(() => null),
    ]);
    const reportRaw = reportsRes ? unwrapResult(reportsRes) : {};
    return {
      invoices: listOf<Rec>(invoicesRes, 'invoices'),
      report: asRec(asRec(reportRaw).report ?? reportRaw),
    };
  }, []);

  const invoices = useMemo(() => data?.invoices ?? [], [data]);
  const report = data?.report ?? {};
  const selected = useMemo(
    () => invoices.find((invoice) => str(invoice.id) === selectedId) ?? null,
    [invoices, selectedId],
  );

  const setItem = (index: number, key: keyof ItemRow, value: string) =>
    setItems((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));

  const addItem = () => setItems((prev) => [...prev, { ...emptyItem }]);
  const removeItem = (index: number) =>
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const lineItems = items
      .filter((row) => row.description.trim() && row.rate.trim())
      .map((row) => ({
        description: row.description.trim(),
        qty: num(row.qty, 1),
        rate: num(row.rate, 0),
        gstRate: num(row.gstRate, 18),
      }));
    if (!customerName.trim()) {
      setFormError('Customer name is required.');
      return;
    }
    if (lineItems.length === 0) {
      setFormError('Add at least one line item with a description and rate.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await india.post('/business/invoices', {
        customerName: customerName.trim(),
        ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
        ...(customerState.trim() ? { customerState: customerState.trim() } : {}),
        ...(dueDate ? { dueDate } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lineItems,
      });
      const created = asRec(unwrapResult(res).invoice ?? unwrapResult(res));
      setCustomerName('');
      setCustomerPhone('');
      setCustomerState('');
      setDueDate('');
      setNotes('');
      setItems([{ ...emptyItem }]);
      if (str(created.id)) {
        setSelectedId(str(created.id));
      }
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const openInvoice = (invoice: Rec) => {
    setSelectedId(str(invoice.id));
    setPaymentAmount(str(invoice.balanceDue ?? invoice.grandTotal, ''));
    setPaymentMethod('cash');
    setPaymentReference('');
    setPaymentError(null);
    setPaymentNotice(null);
    setExportOutput(null);
    setExportError(null);
  };

  const handlePayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const amount = num(paymentAmount, 0);
    if (amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.');
      return;
    }
    setPaying(true);
    setPaymentError(null);
    setPaymentNotice(null);
    try {
      const res = await india.post(
        `/business/invoices/${encodeURIComponent(str(selected.id))}/payment`,
        {
          amount,
          method: paymentMethod,
          ...(paymentReference.trim() ? { reference: paymentReference.trim() } : {}),
        },
      );
      const unwrapped = unwrapResult(res);
      setPaymentNotice(
        `Payment recorded. Outstanding balance: ${formatInr(unwrapped.outstanding ?? asRec(unwrapped.invoice).balanceDue)}.`,
      );
      setPaymentAmount('');
      setPaymentReference('');
      reload();
    } catch (err) {
      setPaymentError(errMsg(err));
    } finally {
      setPaying(false);
    }
  };

  const handleExport = async (invoice: Rec, format: 'csv' | 'xml') => {
    setExportError(null);
    try {
      const res = await india.get(
        withQuery(`/business/invoices/${encodeURIComponent(str(invoice.id))}/export`, { format }),
      );
      const content =
        typeof res === 'string' ? res : str(asRec(unwrapResult(res)).content ?? asRec(res)[format]);
      setExportOutput({ format, content });
      downloadText(
        `${str(invoice.invoiceNumber, 'invoice')}.${format}`,
        content,
        format === 'csv' ? 'text/csv' : 'application/xml',
      );
    } catch (err) {
      setExportError(errMsg(err));
    }
  };

  const sales = asRec(report.sales);
  const outstanding = asRec(report.outstanding);
  const paid = asRec(report.paid);
  const lineItems =
    selected && Array.isArray(selected.lineItems)
      ? (selected.lineItems as unknown[]).map((item) => asRec(item))
      : [];
  const payments =
    selected && Array.isArray(selected.payments)
      ? (selected.payments as unknown[]).map((item) => asRec(item))
      : [];

  return (
    <div className="space-y-4">
      <ErrorAlert message={error} />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Sales" value={formatInr(sales.total)} />
        <Stat label="GST collected" value={formatInr(sales.gst)} />
        <Stat label="Outstanding" value={formatInr(outstanding.total)} />
        <Stat label="Paid" value={formatInr(paid.total)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <Card title="Invoices">
          {loading && invoices.length === 0 ? (
            <p className="text-sm text-text-secondary">Loading invoices…</p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-text-secondary">
              No invoices yet. Create your first GST invoice.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                  <tr>
                    <th className="py-2 pr-3">Invoice</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Total</th>
                    <th className="py-2 pr-3">Balance</th>
                    <th className="py-2 pr-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((invoice, index) => (
                    <tr
                      key={str(invoice.id, `inv-${index}`)}
                      className="border-b border-border-light last:border-0"
                    >
                      <td className="py-2 pr-3 font-medium text-text-primary">
                        {str(invoice.invoiceNumber, '—')}
                        <div className="text-xs text-text-secondary">{str(invoice.date)}</div>
                      </td>
                      <td className="py-2 pr-3">{str(invoice.customerName, '—')}</td>
                      <td className="py-2 pr-3">{str(invoice.status, 'draft')}</td>
                      <td className="py-2 pr-3">{formatInr(invoice.grandTotal)}</td>
                      <td className="py-2 pr-3">{formatInr(invoice.balanceDue)}</td>
                      <td className="py-2 pr-3">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openInvoice(invoice)}
                        >
                          {selectedId === str(invoice.id) ? 'Open' : 'View'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Create invoice">
          <form className="space-y-3" onSubmit={handleCreate} noValidate>
            <TextField
              label="Customer name"
              value={customerName}
              onChange={setCustomerName}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Phone" value={customerPhone} onChange={setCustomerPhone} />
              <TextField label="Customer state" value={customerState} onChange={setCustomerState} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                  Line items
                </span>
                <Button type="button" size="sm" variant="outline" onClick={addItem}>
                  Add item
                </Button>
              </div>
              {items.map((row, index) => (
                <div key={index} className="space-y-2 rounded-lg border border-border-light p-2">
                  <TextField
                    label={`Item ${index + 1} description`}
                    value={row.description}
                    onChange={(v) => setItem(index, 'description', v)}
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <TextField
                      label="Qty"
                      type="number"
                      value={row.qty}
                      onChange={(v) => setItem(index, 'qty', v)}
                    />
                    <TextField
                      label="Rate (₹)"
                      type="number"
                      value={row.rate}
                      onChange={(v) => setItem(index, 'rate', v)}
                    />
                    <TextField
                      label="GST %"
                      type="number"
                      value={row.gstRate}
                      onChange={(v) => setItem(index, 'gstRate', v)}
                    />
                  </div>
                  {items.length > 1 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove item ${index + 1}`}
                      onClick={() => removeItem(index)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Due date" type="date" value={dueDate} onChange={setDueDate} />
              <TextField label="Notes" value={notes} onChange={setNotes} />
            </div>
            <ErrorAlert message={formError} />
            <Button type="submit" disabled={saving}>
              {saving ? 'Creating…' : 'Create invoice'}
            </Button>
          </form>
        </Card>
      </div>

      {selected ? (
        <Card
          title={`Invoice ${str(selected.invoiceNumber, '')}`}
          actions={
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleExport(selected, 'csv')}
              >
                Export CSV
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleExport(selected, 'xml')}
              >
                Export XML
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="text-xs text-text-secondary">
              {str(selected.customerName)} · {str(selected.date)} · Status:{' '}
              {str(selected.status, 'draft')}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                  <tr>
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2 pr-3">Qty</th>
                    <th className="py-2 pr-3">Rate</th>
                    <th className="py-2 pr-3">GST %</th>
                    <th className="py-2 pr-3">GST</th>
                    <th className="py-2 pr-3">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((item, index) => (
                    <tr key={index} className="border-b border-border-light last:border-0">
                      <td className="py-2 pr-3">{str(item.description)}</td>
                      <td className="py-2 pr-3">{num(item.qty, 0)}</td>
                      <td className="py-2 pr-3">{formatInr(item.rate)}</td>
                      <td className="py-2 pr-3">{num(item.gstRate, 0)}%</td>
                      <td className="py-2 pr-3">{formatInr(item.gst)}</td>
                      <td className="py-2 pr-3">{formatInr(item.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="Subtotal" value={formatInr(selected.subtotal)} />
              <Stat label="Total GST" value={formatInr(selected.totalGst)} />
              <Stat label="Grand total" value={formatInr(selected.grandTotal)} />
              <Stat label="Balance due" value={formatInr(selected.balanceDue)} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-text-primary">Payments</h3>
                {payments.length === 0 ? (
                  <p className="text-xs text-text-secondary">No payments recorded.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-text-secondary">
                    {payments.map((payment, index) => (
                      <li key={str(payment.id, `pay-${index}`)}>
                        {formatInr(payment.amount)} via {str(payment.method)} · {str(payment.date)}
                        {payment.reference ? ` · ${str(payment.reference)}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                <form
                  className="space-y-2 border-t border-border-light pt-3"
                  onSubmit={handlePayment}
                  noValidate
                >
                  <h4 className="text-sm font-semibold text-text-primary">Record payment</h4>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <TextField
                      label="Amount (₹)"
                      type="number"
                      value={paymentAmount}
                      onChange={setPaymentAmount}
                    />
                    <SelectField
                      label="Method"
                      value={paymentMethod}
                      onChange={setPaymentMethod}
                      options={PAYMENT_METHODS}
                    />
                    <TextField
                      label="Reference"
                      value={paymentReference}
                      onChange={setPaymentReference}
                    />
                  </div>
                  <ErrorAlert message={paymentError} />
                  {paymentNotice ? <Notice variant="success">{paymentNotice}</Notice> : null}
                  <Button type="submit" size="sm" disabled={paying}>
                    {paying ? 'Saving…' : 'Record payment'}
                  </Button>
                </form>
              </div>
              <div className="space-y-2">
                <ErrorAlert message={exportError} />
                {exportOutput ? (
                  <>
                    <h3 className="text-xs font-semibold uppercase text-text-secondary">
                      Exported {exportOutput.format.toUpperCase()}
                    </h3>
                    <pre className="max-h-48 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
                      {exportOutput.content}
                    </pre>
                  </>
                ) : (
                  <p className="text-xs text-text-secondary">
                    Export this invoice as CSV or Tally-compatible XML.
                  </p>
                )}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      {Object.keys(report).length > 0 ? (
        <Card title="Reports">
          <DataView data={report} />
        </Card>
      ) : null}
    </div>
  );
}
