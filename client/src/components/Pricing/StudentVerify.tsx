import { useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Button, OGDialog, OGDialogTemplate, Spinner } from '@librechat/client';
import type { TStudentStatusResponse } from 'librechat-data-provider';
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

function errorMessage(error: unknown): string {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return message || 'Verification failed. Please try again.';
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
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const onVerify = (event: React.FormEvent) => {
    event.preventDefault();
    reset();
    verify.mutate(code.trim(), {
      onSuccess: () => {
        onOpenChange(false);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const busy = submit.isPending || verify.isPending;

  let body: React.ReactNode;
  if (statusQuery.isLoading) {
    body = (
      <div className="flex min-h-24 items-center justify-center">
        <Spinner />
      </div>
    );
  } else if (status === 'verified') {
    body = (
      <div className="space-y-2 text-sm text-text-secondary">
        <p className="font-medium text-text-primary">{localize('com_ui_student_verified')}</p>
        {statusQuery.data?.college && <p>{statusQuery.data.college}</p>}
        {statusQuery.data?.verifiedUntil && (
          <p>
            {localize('com_ui_student_valid_until')}{' '}
            {new Date(statusQuery.data.verifiedUntil).toLocaleDateString()}
          </p>
        )}
        <p>{localize('com_ui_student_plan_hint')}</p>
      </div>
    );
  } else if (status === 'pending') {
    body = (
      <form onSubmit={onVerify} className="space-y-3">
        <p className="text-sm text-text-secondary">
          {localize('com_ui_student_code_sent', { 0: statusQuery.data?.email ?? '' })}
        </p>
        <label className="block text-sm text-text-primary" htmlFor="student-code">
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
          className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-center text-lg tracking-[0.4em] text-text-primary"
        />
        {error && <p className="text-sm text-text-primary">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={resend.isPending}
            onClick={() => resend.mutate()}
          >
            {localize('com_ui_student_resend')}
          </Button>
          <Button type="submit" disabled={busy || code.length !== 6}>
            {busy ? <Spinner className="size-4" /> : localize('com_ui_student_confirm')}
          </Button>
        </div>
      </form>
    );
  } else {
    body = (
      <form onSubmit={onSubmit} className="space-y-3">
        <p className="text-sm text-text-secondary">{localize('com_ui_student_intro')}</p>
        <label className="block text-sm text-text-primary" htmlFor="student-college">
          {localize('com_ui_student_college')}
        </label>
        <input
          id="student-college"
          required
          value={college}
          onChange={(e) => setCollege(e.target.value)}
          className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
        />
        <label className="block text-sm text-text-primary" htmlFor="student-email">
          {localize('com_ui_student_email')}
        </label>
        <input
          id="student-email"
          type="email"
          required
          placeholder="name@college.ac.in"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
        />
        <label className="block text-sm text-text-primary" htmlFor="student-id">
          {localize('com_ui_student_id')}
        </label>
        <input
          id="student-id"
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
        <label
          htmlFor="student-id"
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border-light px-3 py-2 text-sm text-text-primary transition-colors hover:bg-surface-hover"
        >
          <Paperclip className="size-4" aria-hidden="true" />
          {file ? file.name : localize('com_ui_student_choose_file')}
        </label>
        <p className="text-xs text-text-secondary">{localize('com_ui_student_id_hint')}</p>
        <label className="flex items-start gap-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5"
          />
          <span>{localize('com_ui_student_consent')}</span>
        </label>
        {error && <p className="text-sm text-text-primary">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? <Spinner className="size-4" /> : localize('com_ui_student_submit')}
        </Button>
      </form>
    );
  }

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_student_verify_title')}
        className="max-h-[calc(100dvh-2rem)] w-11/12 max-w-md"
        main={<div className="max-h-[70dvh] overflow-y-auto pr-1">{body}</div>}
      />
    </OGDialog>
  );
}
