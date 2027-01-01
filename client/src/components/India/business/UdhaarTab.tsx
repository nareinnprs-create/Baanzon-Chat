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

export default function UdhaarTab() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerError, setCustomerError] = useState<string | null>(null);
  const [savingCustomer, setSavingCustomer] = useState(false);

  const [entryCustomerId, setEntryCustomerId] = useState('');
  const [entryType, setEntryType] = useState('credit');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryDueAt, setEntryDueAt] = useState('');
  const [entryError, setEntryError] = useState<string | null>(null);
  const [savingEntry, setSavingEntry] = useState(false);

  const [reminderLanguage, setReminderLanguage] = useState('en');
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [reminder, setReminder] = useState<Rec | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(async () => {
    const [customersRes, udhaarRes] = await Promise.all([
      india.get('/business/customers'),
      india.get('/business/udhaar'),
    ]);
    const summary = asRec(unwrapResult(udhaarRes));
    return {
      customers: listOf<Rec>(customersRes, 'customers'),
      ledgers: listOf<Rec>(udhaarRes, 'ledgers'),
      totalOutstanding: num(summary.totalOutstanding, 0),
      aging: asRec(summary.aging),
    };
  }, []);

  const customers = useMemo(() => data?.customers ?? [], [data]);
  const ledgers = useMemo(() => data?.ledgers ?? [], [data]);
  const aging = data?.aging ?? {};

  const customerOptions = [
    {
      value: '',
      label:
        customers.length === 0
          ? l('com_ui_india_business_add_customer_first', 'Add a customer first')
          : l('com_ui_india_business_select_customer', 'Select customer'),
    },
    ...customers.map((customer) => ({
      value: str(customer.id),
      label: str(customer.name, str(customer.id)),
    })),
  ];

  const handleCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!customerName.trim()) {
      setCustomerError(
        l('com_ui_india_business_customer_name_required', 'Customer name is required.'),
      );
      return;
    }
    setSavingCustomer(true);
    setCustomerError(null);
    try {
      const res = await india.post('/business/customers', {
        name: customerName.trim(),
        ...(customerPhone.trim() ? { phone: customerPhone.trim() } : {}),
      });
      const created = asRec(unwrapResult(res).customer ?? unwrapResult(res));
      setCustomerName('');
      setCustomerPhone('');
      if (str(created.id) && !entryCustomerId) {
        setEntryCustomerId(str(created.id));
      }
      reload();
    } catch (err) {
      setCustomerError(errMsg(err));
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleEntry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!entryCustomerId) {
      setEntryError(l('com_ui_india_business_select_customer_error', 'Select a customer.'));
      return;
    }
    if (num(entryAmount, 0) <= 0) {
      setEntryError(
        l('com_ui_india_business_amount_positive', 'Enter an amount greater than zero.'),
      );
      return;
    }
    setSavingEntry(true);
    setEntryError(null);
    try {
      await india.post('/business/udhaar/entries', {
        customerId: entryCustomerId,
        type: entryType,
        amount: num(entryAmount, 0),
        ...(entryNote.trim() ? { note: entryNote.trim() } : {}),
        ...(entryDueAt ? { dueAt: entryDueAt } : {}),
      });
      setEntryAmount('');
      setEntryNote('');
      setEntryDueAt('');
      reload();
    } catch (err) {
      setEntryError(errMsg(err));
    } finally {
      setSavingEntry(false);
    }
  };

  const handleReminder = async (customerId: string) => {
    setRemindingId(customerId);
    setReminderError(null);
    setReminder(null);
    try {
      const res = await india.post('/business/udhaar/reminders', {
        customerId,
        language: reminderLanguage,
      });
      const unwrapped = unwrapResult(res);
      setReminder(asRec(unwrapped.reminder ?? unwrapped));
    } catch (err) {
      setReminderError(errMsg(err));
    } finally {
      setRemindingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorAlert message={error} />

      <div className="grid gap-3 sm:grid-cols-5">
        <Stat
          label={l('com_ui_india_business_total_outstanding', 'Total outstanding')}
          value={formatInr(data?.totalOutstanding)}
        />
        <Stat
          label={l('com_ui_india_business_aging_0_30', '0-30 days')}
          value={formatInr(aging['0-30'])}
        />
        <Stat
          label={l('com_ui_india_business_aging_31_60', '31-60 days')}
          value={formatInr(aging['31-60'])}
        />
        <Stat
          label={l('com_ui_india_business_aging_61_90', '61-90 days')}
          value={formatInr(aging['61-90'])}
        />
        <Stat
          label={l('com_ui_india_business_aging_90_plus', '90+ days')}
          value={formatInr(aging['90+'])}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={l('com_ui_india_business_add_customer', 'Add customer')}>
          <form className="space-y-3" onSubmit={handleCustomer} noValidate>
            <TextField
              label={l('com_ui_india_business_customer_name_label', 'Customer name')}
              value={customerName}
              onChange={setCustomerName}
              required
            />
            <TextField
              label={l('com_ui_india_business_phone_label', 'Phone')}
              value={customerPhone}
              onChange={setCustomerPhone}
            />
            <ErrorAlert message={customerError} />
            <Button type="submit" disabled={savingCustomer}>
              {savingCustomer
                ? l('com_ui_india_business_saving', 'Saving…')
                : l('com_ui_india_business_add_customer', 'Add customer')}
            </Button>
          </form>
        </Card>

        <Card title={l('com_ui_india_business_record_udhaar_entry', 'Record udhaar entry')}>
          <form className="space-y-3" onSubmit={handleEntry} noValidate>
            <SelectField
              label={l('com_ui_india_business_customer_label', 'Customer')}
              value={entryCustomerId}
              onChange={setEntryCustomerId}
              options={customerOptions}
            />
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label={l('com_ui_india_business_type_label', 'Type')}
                value={entryType}
                onChange={setEntryType}
                options={[
                  {
                    value: 'credit',
                    label: l('com_ui_india_business_credit_udhaar', 'Credit (udhaar)'),
                  },
                  {
                    value: 'payment',
                    label: l('com_ui_india_business_payment_received', 'Payment received'),
                  },
                ]}
              />
              <TextField
                label={l('com_ui_india_business_amount_label', 'Amount (₹)')}
                type="number"
                value={entryAmount}
                onChange={setEntryAmount}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_business_note_label', 'Note')}
                value={entryNote}
                onChange={setEntryNote}
              />
              <TextField
                label={l('com_ui_india_business_due_date_label', 'Due date')}
                type="date"
                value={entryDueAt}
                onChange={setEntryDueAt}
              />
            </div>
            <ErrorAlert message={entryError} />
            <Button type="submit" disabled={savingEntry || customers.length === 0}>
              {savingEntry
                ? l('com_ui_india_business_saving', 'Saving…')
                : l('com_ui_india_business_save_entry', 'Save entry')}
            </Button>
          </form>
        </Card>

        <Card title={l('com_ui_india_business_payment_reminders_title', 'Payment reminders')}>
          <div className="space-y-3">
            <SelectField
              label={l('com_ui_india_business_reminder_language_label', 'Reminder language')}
              value={reminderLanguage}
              onChange={setReminderLanguage}
              options={[
                { value: 'en', label: l('com_ui_india_business_language_english', 'English') },
                { value: 'hi', label: l('com_ui_india_business_language_hindi', 'Hindi') },
                {
                  value: 'hinglish',
                  label: l('com_ui_india_business_language_hinglish', 'Hinglish'),
                },
              ]}
            />
            <p className="text-xs text-text-secondary">
              {l(
                'com_ui_india_business_reminder_description',
                'Use the reminder button on a customer ledger to draft a polite payment reminder with a UPI link.',
              )}
            </p>
            <ErrorAlert message={reminderError} />
            {reminder ? (
              <div className="space-y-2">
                <Notice variant="success">
                  {l(
                    'com_ui_india_business_reminder_ready_for',
                    `Reminder ready for ${str(
                      reminder.customerName,
                      l('com_ui_india_business_customer_lowercase', 'customer'),
                    )}`,
                  )}
                </Notice>
                <pre className="whitespace-pre-wrap rounded-lg bg-surface-secondary p-3 text-xs text-text-primary">
                  {str(reminder.text ?? reminder.message)}
                </pre>
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      <Card title={l('com_ui_india_business_customer_ledgers_title', 'Customer ledgers')}>
        {loading && ledgers.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_business_loading_udhaar_ledger', 'Loading udhaar ledger…')}
          </p>
        ) : ledgers.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l(
              'com_ui_india_business_no_customers_ledger',
              'No customers yet. Add a customer to start tracking udhaar.',
            )}
          </p>
        ) : (
          <ul className="space-y-3">
            {ledgers.map((ledger, index) => {
              const customerId = str(ledger.customerId, `ledger-${index}`);
              const entries = Array.isArray(ledger.entries)
                ? (ledger.entries as unknown[]).map((item) => asRec(item))
                : [];
              return (
                <li key={customerId} className="rounded-lg border border-border-light p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-text-primary">
                        {str(
                          ledger.customerName,
                          l('com_ui_india_business_customer_label', 'Customer'),
                        )}
                        {ledger.phone ? ` · ${str(ledger.phone)}` : ''}
                      </div>
                      <div className="text-xs text-text-secondary">
                        {l('com_ui_india_business_credit_label', 'Credit')}{' '}
                        {formatInr(ledger.totalCredit)} ·{' '}
                        {l('com_ui_india_business_paid_label', 'Paid')}{' '}
                        {formatInr(ledger.totalPaid)}
                        {ledger.oldestDueDate
                          ? ` · ${l('com_ui_india_business_oldest_due_label', 'Oldest due')} ${str(ledger.oldestDueDate)}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-text-primary">
                        {formatInr(ledger.balance)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={remindingId === customerId || num(ledger.balance, 0) <= 0}
                        onClick={() => handleReminder(customerId)}
                      >
                        {remindingId === customerId
                          ? l('com_ui_india_business_drafting', 'Drafting…')
                          : l('com_ui_india_business_send_reminder', 'Send reminder')}
                      </Button>
                    </div>
                  </div>
                  {entries.length > 0 ? (
                    <ul className="mt-2 space-y-1 border-t border-border-light pt-2 text-xs text-text-secondary">
                      {entries.map((entry, entryIndex) => (
                        <li
                          key={str(entry.id, `entry-${entryIndex}`)}
                          className="flex flex-wrap justify-between gap-2"
                        >
                          <span>
                            {str(entry.date)} · {str(entry.type)} · {formatInr(entry.amount)}
                            {entry.note ? ` · ${str(entry.note)}` : ''}
                            {entry.dueAt
                              ? ` · ${l('com_ui_india_business_due_label', 'due')} ${str(entry.dueAt)}`
                              : ''}
                          </span>
                          <span>
                            {l('com_ui_india_business_balance_label', 'Balance')}{' '}
                            {formatInr(entry.runningBalance)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {reminder && reminder.upi ? (
        <Card
          title={l('com_ui_india_business_reminder_payment_details', 'Reminder payment details')}
        >
          <DataView data={reminder.upi} />
        </Card>
      ) : null}
    </div>
  );
}
