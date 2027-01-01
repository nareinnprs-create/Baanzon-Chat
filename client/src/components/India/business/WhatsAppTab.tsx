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
import { localizeOrFallback } from '~/components/India/shared/localize';
import { useLocalize } from '~/hooks';

export default function WhatsAppTab() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const INTENTS = [
    { value: 'reply', label: l('com_ui_india_business_intent_reply', 'Reply to customer') },
    { value: 'product', label: l('com_ui_india_business_intent_product', 'Product description') },
    { value: 'campaign', label: l('com_ui_india_business_intent_campaign', 'Campaign message') },
    { value: 'review', label: l('com_ui_india_business_intent_review', 'Review response') },
    {
      value: 'order_status',
      label: l('com_ui_india_business_intent_order_status', 'Order status update'),
    },
  ];

  const LANGUAGES = [
    { value: 'en', label: l('com_ui_india_business_language_english', 'English') },
    { value: 'hi', label: l('com_ui_india_business_language_hindi', 'Hindi') },
    { value: 'hinglish', label: l('com_ui_india_business_language_hinglish', 'Hinglish') },
  ];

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
      <Card title={l('com_ui_india_business_whatsapp_copilot_card_title', 'WhatsApp copilot')}>
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <SelectField
            label={l('com_ui_india_business_intent_label', 'Intent')}
            value={intent}
            onChange={setIntent}
            options={INTENTS}
          />
          <SelectField
            label={l('com_ui_india_business_language_label', 'Language')}
            value={language}
            onChange={setLanguage}
            options={LANGUAGES}
          />
          <TextAreaField
            label={l('com_ui_india_business_customer_message_label', 'Customer message or brief')}
            value={message}
            onChange={setMessage}
            rows={4}
            placeholder={l(
              'com_ui_india_business_customer_message_placeholder',
              'e.g. Is this available in blue? When will it deliver?',
            )}
          />
          <TextField
            label={l('com_ui_india_business_context_label', 'Context (optional)')}
            value={context}
            onChange={setContext}
            placeholder={l(
              'com_ui_india_business_context_placeholder',
              'e.g. Product: cotton kurta, price ₹899, delivery 3 days',
            )}
          />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy
              ? l('com_ui_india_business_generating', 'Generating…')
              : l('com_ui_india_business_generate_message', 'Generate message')}
          </Button>
        </form>
      </Card>

      <Card title={l('com_ui_india_business_generated_message_title', 'Generated message')}>
        {!result ? (
          <p className="text-sm text-text-secondary">
            {l(
              'com_ui_india_business_generated_message_empty',
              "Draft customer replies, product descriptions, campaigns and order updates in your customer's language.",
            )}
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
                {l('com_ui_india_business_safety_check_label', 'Safety check:')}{' '}
                {asRec(result.safety).safe === false
                  ? l('com_ui_india_business_safety_flagged', 'flagged and replaced')
                  : l('com_ui_india_business_safety_passed', 'passed')}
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
