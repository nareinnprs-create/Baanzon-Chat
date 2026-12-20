import { useState } from 'react';
import { BadgeCheck, Check, Paperclip } from 'lucide-react';
import { Alert, Button, OGDialog, OGDialogTemplate, Spinner } from '@librechat/client';
import type { TStudentStatusResponse } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useResendStudentCode,
  useStudentStatus,
  useSubmitStudent,
  useVerifyStudent,
} from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Student verification: college email + student-ID upload, then a one-time code.
 * The server approves immediately when the code matches, so there is no review
 * wait; the verified state unlocks the 50% Pro Student plan.
 */

const inputClass =
  'w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-50';

function errorMessage(error: unknown): string | undefined {
  return (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
}

export default function StudentVerify({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const statusQuery = useStudentStatus({ enabled: open });
  const submit = useSubmitStudent();
  const verify = useVerifyStudent();
  const resend = useResendStudentCode();

  const status: TStudentStatusResponse['status'] = statusQuery.data?.status ?? 'none';
  const [college, setCollege] = useState('');
  const [email, setEmail] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const reset = () => {
    setError('');
    setCode('');
  };

  const fallbackError = () =>
    localize('com_ui_student_verify_error' as TranslationKeys, {
      defaultValue: 'Verification failed. Please try again.',
    });

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    reset();
    if (!file) {
      setError(localize('com_ui_student_id_required'));
      return;
    }
    if (!consent) {
      setError(localize('com_ui_student_consent_required'));
      return;
    }
    const form = new FormData();
    form.append('college', college);
    form.append('email', email);
    form.append('id', file);
    submit.mutate(form, {
      onSuccess: () => {
        setFile(null);
        setConsent(false);
      },
      onError: (err) => setError(errorMessage(err) ?? fallbackError()),
    });
  };

  const onVerify = (event: React.FormEvent) => {
    event.preventDefault();
    reset();
    verify.mutate(code.trim(), {
      onSuccess: () => {
        onOpenChange(false);
      },
      onError: (err) => setError(errorMessage(err) ?? fallbackError()),
    });
  };

  const onResend = () => {
    setError('');
    resend.mutate(undefined, {
      onError: (err) => setError(errorMessage(err) ?? fallbackError()),
    });
  };

  const busy = submit.isPending || verify.isPending;

  let body: React.ReactNode;
  if (statusQuery.isLoading) {
    body = (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-24 items-center justify-center gap-2 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        <span className="sr-only">{localize('com_ui_loading')}</span>
      </div>
    );
  } else if (status === 'verified') {
    body = (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-xl border border-status-success-border bg-status-success-subtle p-4">
          <BadgeCheck className="mt-0.5 size-5 shrink-0 text-status-success" aria-hidden="true" />
          <div className="space-y-1 text-sm text-text-secondary">
            <p className="font-semibold text-text-primary">{localize('com_ui_student_verified')}</p>
            {statusQuery.data?.college && <p>{statusQuery.data.college}</p>}
            {statusQuery.data?.verifiedUntil && (
              <p>
                {localize('com_ui_student_valid_until')}{' '}
                {new Date(statusQuery.data.verifiedUntil).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>
        <p className="text-sm text-text-secondary">{localize('com_ui_student_plan_hint')}</p>
      </div>
    );
  } else if (status === 'pending') {
    body = (
      <form onSubmit={onVerify} className="space-y-4">
        <p className="text-sm text-text-secondary">
          {localize('com_ui_student_code_sent', { 0: statusQuery.data?.email ?? '' })}
        </p>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-text-primary" htmlFor="student-code">
            {localize('com_ui_student_code')}
          </label>
          <input
            id="student-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            aria-invalid={error !== ''}
            className={`${inputClass} text-center text-lg tracking-[0.4em]`}
          />
        </div>
        {error !== '' && (
          <Alert variant="error" className="text-sm">
            {error}
          </Alert>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={resend.isPending}
            onClick={onResend}
          >
            {resend.isPending ? <Spinner className="size-4" aria-hidden="true" /> : null}
            {localize('com_ui_student_resend')}
          </Button>
          <Button type="submit" disabled={busy || code.length !== 6} className="sm:min-w-32">
            {busy ? (
              <Spinner className="size-4" aria-hidden="true" />
            ) : (
              localize('com_ui_student_confirm')
            )}
          </Button>
        </div>
      </form>
    );
  } else {
    body = (
      <form onSubmit={onSubmit} className="space-y-4">
        <p className="text-sm text-text-secondary">{localize('com_ui_student_intro')}</p>
        {status === 'rejected' && (
          <Alert variant="warning" className="text-sm">
            {localize('com_ui_student_rejected_hint' as TranslationKeys, {
              defaultValue: 'Your previous verification was not approved. You can try again below.',
            })}
          </Alert>
        )}
        {status === 'expired' && (
          <Alert variant="warning" className="text-sm">
            {localize('com_ui_student_expired_hint' as TranslationKeys, {
              defaultValue: 'Your student verification expired. Verify again to keep the discount.',
            })}
          </Alert>
        )}
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-text-primary" htmlFor="student-college">
            {localize('com_ui_student_college')}
          </label>
          <input
            id="student-college"
            required
            value={college}
            onChange={(e) => setCollege(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-text-primary" htmlFor="student-email">
            {localize('com_ui_student_email')}
          </label>
          <input
            id="student-email"
            type="email"
            required
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-text-primary">
            {localize('com_ui_student_id')}
          </span>
          <input
            id="student-id"
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            aria-describedby="student-id-hint"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
          <label
            htmlFor="student-id"
            className="inline-flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary transition-colors focus-within:ring-2 focus-within:ring-ring-primary hover:bg-surface-hover"
          >
            {file ? (
              <Check className="size-4 shrink-0 text-status-success" aria-hidden="true" />
            ) : (
              <Paperclip className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {file ? file.name : localize('com_ui_student_choose_file')}
            </span>
          </label>
          <p id="student-id-hint" className="text-xs text-text-secondary">
            {localize('com_ui_student_id_hint')}
          </p>
        </div>
        <label className="flex items-start gap-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 rounded border-border-light accent-accent-primary"
          />
          <span>{localize('com_ui_student_consent')}</span>
        </label>
        {error !== '' && (
          <Alert variant="error" className="text-sm">
            {error}
          </Alert>
        )}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? (
            <Spinner className="size-4" aria-hidden="true" />
          ) : (
            localize('com_ui_student_submit')
          )}
        </Button>
      </form>
    );
  }

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_student_verify_title')}
        className="max-h-[calc(100dvh-2rem)] w-11/12 max-w-md"
        main={<div className="max-h-[70dvh] overflow-y-auto px-1">{body}</div>}
      />
    </OGDialog>
  );
}
