import { useState } from 'react';
import { dataService } from 'librechat-data-provider';
import { Button, Spinner, useToastContext } from '@librechat/client';
import type { TStudentVerificationRow } from 'librechat-data-provider';
import { useRevokeStudent, useStudentVerifications } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Admin view of student verifications. Approval happens automatically on the
 * OTP, so this page is the post-hoc audit: see the submitted ID (for 30 days),
 * spot fraud, and revoke a verification.
 */

function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function Row({ row }: { row: TStudentVerificationRow }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const revoke = useRevokeStudent();
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(false);

  const loadImage = async () => {
    setLoading(true);
    try {
      const blob = await dataService.getStudentVerificationImage(row._id);
      setImageUrl(URL.createObjectURL(blob));
    } catch {
      showToast({ message: localize('com_ui_student_image_missing'), status: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <li className="rounded-lg border border-border-light bg-surface-secondary p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text-primary">{row.email}</p>
          <p className="truncate text-xs text-text-secondary">
            {`${row.college} · ${row.status} · ${formatDate(row.createdAt)}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {row.status === 'approved' && (
            <Button size="sm" variant="outline" onClick={loadImage} disabled={loading}>
              {loading ? <Spinner className="size-3" /> : localize('com_ui_student_view_id')}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={revoke.isPending || row.status !== 'approved'}
            onClick={() =>
              revoke.mutate(
                { userId: row.userId, note: 'revoked from admin' },
                {
                  onSuccess: () =>
                    showToast({ message: localize('com_ui_student_revoked'), status: 'success' }),
                  onError: () =>
                    showToast({
                      message: localize('com_ui_student_revoke_error'),
                      status: 'error',
                    }),
                },
              )
            }
          >
            {localize('com_ui_student_revoke')}
          </Button>
        </div>
      </div>
      {imageUrl && (
        <img
          src={imageUrl}
          alt={localize('com_ui_student_id')}
          className="mt-3 max-h-80 rounded-md border border-border-light object-contain"
        />
      )}
    </li>
  );
}

export default function StudentVerifications() {
  const localize = useLocalize();
  const [status, setStatus] = useState('');
  const query = useStudentVerifications(true, status || undefined);
  const items = query.data?.items ?? [];

  let body: React.ReactNode;
  if (query.isLoading) {
    body = (
      <div className="flex min-h-24 items-center justify-center">
        <Spinner />
      </div>
    );
  } else if (items.length === 0) {
    body = <p className="text-sm text-text-secondary">{localize('com_ui_student_admin_empty')}</p>;
  } else {
    body = (
      <ul className="flex flex-col gap-2">
        {items.map((row) => (
          <Row key={row._id} row={row} />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-secondary">{localize('com_ui_student_admin_hint')}</p>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label={localize('com_ui_student_admin_filter')}
          className="rounded-lg border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
        >
          <option value="">{localize('com_ui_student_admin_all')}</option>
          <option value="pending">{localize('com_ui_student_status_pending')}</option>
          <option value="approved">{localize('com_ui_student_status_approved')}</option>
          <option value="revoked">{localize('com_ui_student_status_revoked')}</option>
        </select>
      </div>
      {body}
    </div>
  );
}
