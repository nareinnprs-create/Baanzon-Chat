import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { dataService } from 'librechat-data-provider';
import { Button, ConfirmDialog, Spinner, useToastContext } from '@librechat/client';
import type { TStudentVerificationRow } from 'librechat-data-provider';
import type { AdminColumn } from './AdminDataTable';
import type { TranslationKeys } from '~/hooks';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from './index';
import { useRevokeStudent, useStudentVerifications } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Admin view of student verifications. Approval happens automatically on the
 * OTP, so this page is the post-hoc audit: see the submitted ID (for 30 days),
 * spot fraud, and revoke a verification.
 */

function formatDate(iso?: string | null): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function VerificationActions({ row }: { row: TStudentVerificationRow }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const revoke = useRevokeStudent();
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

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

  const handleRevoke = () => {
    revoke.mutate(
      { userId: row.userId, note: 'revoked from admin' },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          showToast({ message: localize('com_ui_student_revoked'), status: 'success' });
        },
        onError: () => {
          setConfirmOpen(false);
          showToast({
            message: localize('com_ui_student_revoke_error'),
            status: 'error',
          });
        },
      },
    );
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {row.status === 'approved' && (
          <Button size="sm" variant="outline" onClick={loadImage} disabled={loading}>
            {loading ? (
              <Spinner className="size-3" aria-hidden="true" />
            ) : (
              localize('com_ui_student_view_id')
            )}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={revoke.isPending || row.status !== 'approved'}
          onClick={() => setConfirmOpen(true)}
        >
          {localize('com_ui_student_revoke')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={localize('com_ui_student_revoke')}
        description={localizeKey(localize, 'com_ui_student_revoke_confirm')}
        confirmLabel={localize('com_ui_student_revoke')}
        destructive
        loading={revoke.isPending}
        onConfirm={handleRevoke}
      />
      {imageUrl && (
        <img
          src={imageUrl}
          alt={localize('com_ui_student_id')}
          className="max-h-60 rounded-md border border-border-light object-contain"
        />
      )}
    </div>
  );
}

export default function StudentVerifications() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const [status, setStatus] = useState('');
  const query = useStudentVerifications(isAdmin, status || undefined);
  const items = query.data?.items ?? [];

  const statusLabel = (value: string) =>
    localize(`com_ui_student_status_${value}` as TranslationKeys);

  const columns: AdminColumn<TStudentVerificationRow>[] = [
    {
      id: 'student',
      header: localize('com_auth_email'),
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text-primary">{row.email}</p>
          <p className="truncate text-xs text-text-secondary">{row.college}</p>
        </div>
      ),
    },
    {
      id: 'status',
      header: localize('com_ui_feedback_status_label'),
      cell: (row) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {statusLabel(row.status)}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: localize('com_ui_created'),
      cell: (row) => <span className="text-text-secondary">{formatDate(row.createdAt)}</span>,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_actions'),
      cell: (row) => <VerificationActions row={row} />,
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localize('com_ui_student_admin_title')}
      description={localize('com_ui_student_admin_hint')}
      icon={GraduationCap}
      isLoading={query.isLoading}
      loadingLabel={localize('com_ui_student_admin_title')}
      error={query.error != null ? localize('com_ui_error_connection') : null}
      onRetry={typeof query.refetch === 'function' ? () => void query.refetch() : undefined}
      isEmpty={!query.isLoading && query.error == null && items.length === 0}
      empty={
        <AdminEmptyState
          icon={GraduationCap}
          description={localize('com_ui_student_admin_empty')}
        />
      }
      toolbar={
        <AdminToolbar ariaLabel={localize('com_ui_student_admin_filter')}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label={localize('com_ui_student_admin_filter')}
            className="rounded-lg border border-border-light bg-surface-primary px-2 py-1.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
          >
            <option value="">{localize('com_ui_student_admin_all')}</option>
            <option value="pending">{localize('com_ui_student_status_pending')}</option>
            <option value="approved">{localize('com_ui_student_status_approved')}</option>
            <option value="revoked">{localize('com_ui_student_status_revoked')}</option>
          </select>
        </AdminToolbar>
      }
    >
      <AdminDataTable
        rows={items}
        columns={columns}
        getRowId={(row) => row._id}
        ariaLabel={localize('com_ui_student_admin_title')}
      />
    </AdminLayout>
  );
}
