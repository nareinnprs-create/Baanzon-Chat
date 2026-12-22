import { useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  asRec,
  errMsg,
  india,
  str,
  unwrapResult,
  type Rec,
} from '../student/shared';

const INTENTS = [
  { value: 'reply', label: 'Reply to customer' },
  { value: 'product', label: 'Product description' },
  { value: 'campaign', label: 'Campaign message' },
  { value: 'review', label: 'Review response' },
  { value: 'order_status', label: 'Order status update' },
];

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'hinglish', label: 'Hinglish' },
];

export default function WhatsAppTab() {
  const [intent, setIntent] = useState('reply');
  const [message, setMessage] = useState('');
  const [context, setContext] = useState('');
  const [language, setLanguage] = useState('en');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/business/whatsapp-copilot', {
        intent,
        ...(message.trim() ? { message: message.trim() } : {}),
        ...(context.trim() ? { context: context.trim() } : {}),
        language,
      });
      setResult(asRec(unwrapResult(res)));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const replyText = result ? str(result.text ?? result.reply ?? result.message) : '';

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="WhatsApp copilot">
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <SelectField label="Intent" value={intent} onChange={setIntent} options={INTENTS} />
          <SelectField
            label="Language"
            value={language}
            onChange={setLanguage}
            options={LANGUAGES}
          />
          <TextAreaField
            label="Customer message or brief"
            value={message}
            onChange={setMessage}
            rows={4}
            placeholder="e.g. Is this available in blue? When will it deliver?"
          />
          <TextField
            label="Context (optional)"
            value={context}
            onChange={setContext}
            placeholder="e.g. Product: cotton kurta, price ₹899, delivery 3 days"
          />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Generating…' : 'Generate message'}
          </Button>
        </form>
      </Card>

      <Card title="Generated message">
        {!result ? (
          <p className="text-sm text-text-secondary">
            Draft customer replies, product descriptions, campaigns and order updates in your
            customer's language.
          </p>
        ) : (
          <div className="space-y-3">
            {replyText ? (
              <div className="rounded-lg border border-border-light bg-surface-secondary p-3">
                <p className="whitespace-pre-wrap text-sm text-text-primary">{replyText}</p>
              </div>
            ) : null}
            {result.safety ? (
              <Notice variant={asRec(result.safety).safe === false ? 'warning' : 'success'}>
                Safety check:{' '}
                {asRec(result.safety).safe === false ? 'flagged and replaced' : 'passed'}
                {Array.isArray(asRec(result.safety).flags) &&
                (asRec(result.safety).flags as unknown[]).length > 0
                  ? ` (${(asRec(result.safety).flags as unknown[]).join(', ')})`
                  : ''}
              </Notice>
            ) : null}
            <DataView data={result} />
          </div>
        )}
      </Card>
    </div>
  );
}
