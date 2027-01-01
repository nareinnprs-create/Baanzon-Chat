import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  Stat,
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
import { localizeOrFallback } from '~/components/India/shared/localize';
import { useLocalize } from '~/hooks';

interface ItemRow {
  description: string;
  qty: string;
  rate: string;
  gstRate: string;
}

const emptyItem: ItemRow = { description: '', qty: '1', rate: '', gstRate: '18' };

export default function BillingTab() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const PAYMENT_METHODS = [
    { value: 'cash', label: l('com_ui_india_business_payment_method_cash', 'Cash') },
    { value: 'upi', label: l('com_ui_india_business_payment_method_upi', 'UPI') },
    { value: 'card', label: l('com_ui_india_business_payment_method_card', 'Card') },
    {
      value: 'bank_transfer',
      label: l('com_ui_india_business_payment_method_bank_transfer', 'Bank transfer'),
    },
    { value: 'cheque', label: l('com_ui_india_business_payment_method_cheque', 'Cheque') },
    { value: 'other', label: l('com_ui_india_business_payment_method_other', 'Other') },
  ];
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
      setFormError(l('com_ui_india_business_customer_name_required', 'Customer name is required.'));
      return;
    }
    if (lineItems.length === 0) {
      setFormError(
        l(
          'com_ui_india_business_add_line_item_required',
          'Add at least one line item with a description and rate.',
        ),
      );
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
      setPaymentError(
        l(
          'com_ui_india_business_payment_amount_positive',
          'Enter a payment amount greater than zero.',
        ),
      );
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
        l(
          'com_ui_india_business_payment_recorded_outstanding',
          `Payment recorded. Outstanding balance: ${formatInr(
            unwrapped.outstanding ?? asRec(unwrapped.invoice).balanceDue,
          )}.`,
        ),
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
        <Stat label={l('com_ui_india_business_sales', 'Sales')} value={formatInr(sales.total)} />
        <Stat
          label={l('com_ui_india_business_gst_collected', 'GST collected')}
          value={formatInr(sales.gst)}
        />
        <Stat
          label={l('com_ui_india_business_outstanding', 'Outstanding')}
          value={formatInr(outstanding.total)}
        />
        <Stat label={l('com_ui_india_business_paid', 'Paid')} value={formatInr(paid.total)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <Card title={l('com_ui_india_business_invoices_title', 'Invoices')}>
          {loading && invoices.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l('com_ui_india_business_loading_invoices', 'Loading invoices…')}
            </p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l(
                'com_ui_india_business_no_invoices',
                'No invoices yet. Create your first GST invoice.',
              )}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                  <tr>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_invoice_header', 'Invoice')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_customer_header', 'Customer')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_status_header', 'Status')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_total_header', 'Total')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_balance_header', 'Balance')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_actions_header', 'Actions')}
                    </th>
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
                      <td className="py-2 pr-3">
                        {str(invoice.status, l('com_ui_india_business_status_draft', 'draft'))}
                      </td>
                      <td className="py-2 pr-3">{formatInr(invoice.grandTotal)}</td>
                      <td className="py-2 pr-3">{formatInr(invoice.balanceDue)}</td>
                      <td className="py-2 pr-3">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openInvoice(invoice)}
                        >
                          {selectedId === str(invoice.id)
                            ? l('com_ui_india_business_open', 'Open')
                            : l('com_ui_india_business_view', 'View')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={l('com_ui_india_business_create_invoice', 'Create invoice')}>
          <form className="space-y-3" onSubmit={handleCreate} noValidate>
            <TextField
              label={l('com_ui_india_business_customer_name_label', 'Customer name')}
              value={customerName}
              onChange={setCustomerName}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_business_phone_label', 'Phone')}
                value={customerPhone}
                onChange={setCustomerPhone}
              />
              <TextField
                label={l('com_ui_india_business_customer_state_label', 'Customer state')}
                value={customerState}
                onChange={setCustomerState}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                  {l('com_ui_india_business_line_items_label', 'Line items')}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={addItem}>
                  {l('com_ui_india_business_add_item', 'Add item')}
                </Button>
              </div>
              {items.map((row, index) => (
                <div key={index} className="space-y-2 rounded-lg border border-border-light p-2">
                  <TextField
                    label={l(
                      'com_ui_india_business_item_description_label',
                      `Item ${index + 1} description`,
                    )}
                    value={row.description}
                    onChange={(v) => setItem(index, 'description', v)}
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <TextField
                      label={l('com_ui_india_business_qty_label', 'Qty')}
                      type="number"
                      value={row.qty}
                      onChange={(v) => setItem(index, 'qty', v)}
                    />
                    <TextField
                      label={l('com_ui_india_business_rate_label', 'Rate (₹)')}
                      type="number"
                      value={row.rate}
                      onChange={(v) => setItem(index, 'rate', v)}
                    />
                    <TextField
                      label={l('com_ui_india_business_gst_percent_label', 'GST %')}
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
                      aria-label={l(
                        'com_ui_india_business_remove_item_aria_label',
                        `Remove item ${index + 1}`,
                      )}
                      onClick={() => removeItem(index)}
                    >
                      {l('com_ui_india_business_remove', 'Remove')}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_business_due_date_label', 'Due date')}
                type="date"
                value={dueDate}
                onChange={setDueDate}
              />
              <TextField
                label={l('com_ui_india_business_notes_label', 'Notes')}
                value={notes}
                onChange={setNotes}
              />
            </div>
            <ErrorAlert message={formError} />
            <Button type="submit" disabled={saving}>
              {saving
                ? l('com_ui_india_business_creating', 'Creating…')
                : l('com_ui_india_business_create_invoice', 'Create invoice')}
            </Button>
          </form>
        </Card>
      </div>

      {selected ? (
        <Card
          title={l(
            'com_ui_india_business_invoice_title',
            `Invoice ${str(selected.invoiceNumber, '')}`,
          )}
          actions={
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleExport(selected, 'csv')}
              >
                {l('com_ui_india_business_export_csv', 'Export CSV')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleExport(selected, 'xml')}
              >
                {l('com_ui_india_business_export_xml', 'Export XML')}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="text-xs text-text-secondary">
              {str(selected.customerName)} · {str(selected.date)} ·{' '}
              {l('com_ui_india_business_status_label', 'Status:')}{' '}
              {str(selected.status, l('com_ui_india_business_status_draft', 'draft'))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                  <tr>
                    <th className="py-2 pr-3">{l('com_ui_india_business_item_header', 'Item')}</th>
                    <th className="py-2 pr-3">{l('com_ui_india_business_qty_label', 'Qty')}</th>
                    <th className="py-2 pr-3">{l('com_ui_india_business_rate_header', 'Rate')}</th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_gst_percent_label', 'GST %')}
                    </th>
                    <th className="py-2 pr-3">{l('com_ui_india_business_gst_header', 'GST')}</th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_business_total_header', 'Total')}
                    </th>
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
              <Stat
                label={l('com_ui_india_business_subtotal', 'Subtotal')}
                value={formatInr(selected.subtotal)}
              />
              <Stat
                label={l('com_ui_india_business_total_gst', 'Total GST')}
                value={formatInr(selected.totalGst)}
              />
              <Stat
                label={l('com_ui_india_business_grand_total', 'Grand total')}
                value={formatInr(selected.grandTotal)}
              />
              <Stat
                label={l('com_ui_india_business_balance_due', 'Balance due')}
                value={formatInr(selected.balanceDue)}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  {l('com_ui_india_business_payments_title', 'Payments')}
                </h3>
                {payments.length === 0 ? (
                  <p className="text-xs text-text-secondary">
                    {l('com_ui_india_business_no_payments', 'No payments recorded.')}
                  </p>
                ) : (
                  <ul className="space-y-1 text-xs text-text-secondary">
                    {payments.map((payment, index) => (
                      <li key={str(payment.id, `pay-${index}`)}>
                        {formatInr(payment.amount)} {l('com_ui_india_business_payment_via', 'via')}{' '}
                        {str(payment.method)} · {str(payment.date)}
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
                  <h4 className="text-sm font-semibold text-text-primary">
                    {l('com_ui_india_business_record_payment', 'Record payment')}
                  </h4>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <TextField
                      label={l('com_ui_india_business_amount_label', 'Amount (₹)')}
                      type="number"
                      value={paymentAmount}
                      onChange={setPaymentAmount}
                    />
                    <SelectField
                      label={l('com_ui_india_business_method_label', 'Method')}
                      value={paymentMethod}
                      onChange={setPaymentMethod}
                      options={PAYMENT_METHODS}
                    />
                    <TextField
                      label={l('com_ui_india_business_reference_label', 'Reference')}
                      value={paymentReference}
                      onChange={setPaymentReference}
                    />
                  </div>
                  <ErrorAlert message={paymentError} />
                  {paymentNotice ? <Notice variant="success">{paymentNotice}</Notice> : null}
                  <Button type="submit" size="sm" disabled={paying}>
                    {paying
                      ? l('com_ui_india_business_saving', 'Saving…')
                      : l('com_ui_india_business_record_payment', 'Record payment')}
                  </Button>
                </form>
              </div>
              <div className="space-y-2">
                <ErrorAlert message={exportError} />
                {exportOutput ? (
                  <>
                    <h3 className="text-xs font-semibold uppercase text-text-secondary">
                      {l(
                        'com_ui_india_business_exported_format',
                        `Exported ${exportOutput.format.toUpperCase()}`,
                      )}
                    </h3>
                    <pre className="max-h-48 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
                      {exportOutput.content}
                    </pre>
                  </>
                ) : (
                  <p className="text-xs text-text-secondary">
                    {l(
                      'com_ui_india_business_export_description',
                      'Export this invoice as CSV or Tally-compatible XML.',
                    )}
                  </p>
                )}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      {Object.keys(report).length > 0 ? (
        <Card title={l('com_ui_india_business_reports_title', 'Reports')}>
          <DataView data={report} />
        </Card>
      ) : null}
    </div>
  );
}
