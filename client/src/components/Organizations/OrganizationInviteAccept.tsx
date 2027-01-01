import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiBaseUrl } from 'librechat-data-provider';
import { Alert, Button, Spinner } from '@librechat/client';
import type { ReactNode } from 'react';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

interface AcceptedMembership {
  organizationId?: string;
  userId?: string;
  role?: string;
  status?: string;
  idempotent?: boolean;
}

async function organizationRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}/api/organizations${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const body = data as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? `Request failed (${response.status})`);
  }
  return data as T;
}

export default function OrganizationInviteAccept() {
  const localize = useLocalize();
  const { organizationId } = useParams<{ organizationId: string }>();
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState<AcceptedMembership | null>(null);
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async () => {
    if (!organizationId) return;
    setAccepting(true);
    setError(null);
    try {
      const membership = await organizationRequest<AcceptedMembership>(
        `/${encodeURIComponent(organizationId)}/accept`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setAccepted(membership);
      try {
        const organization = await organizationRequest<{ name?: string }>(
          `/${encodeURIComponent(organizationId)}`,
        );
        setOrganizationName(organization.name ?? null);
      } catch {
        /* Organization details are optional; the membership is already accepted. */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('com_ui_organization_invite_error'));
    } finally {
      setAccepting(false);
    }
  };

  let content: ReactNode;
  if (!organizationId) {
    content = (
      <Alert variant="error" role="alert">
        {localize('com_ui_organization_invite_missing')}
      </Alert>
    );
  } else if (accepted != null) {
    content = (
      <>
        <Alert variant="success" role="status">
          {localize('com_ui_organization_invite_accepted')}
        </Alert>
        <div className="flex flex-col gap-1 text-sm text-text-primary">
          <span className="font-medium">{organizationName ?? localize('com_ui_organization')}</span>
          {accepted.role && (
            <span className="text-xs text-text-secondary">
              {localize('com_ui_organization_invite_role')}: {accepted.role}
            </span>
          )}
        </div>
        <Link
          to="/c/new"
          className="inline-flex min-h-10 w-fit items-center text-sm font-medium text-accent-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        >
          {localize('com_ui_organization_invite_go_home')}
        </Link>
      </>
    );
  } else {
    content = (
      <>
        <div className="flex flex-col gap-1 text-sm text-text-primary">
          <span className="text-xs text-text-secondary">
            {localize('com_ui_organization_invite_id')}
          </span>
          <span className="break-all font-mono text-xs">{organizationId}</span>
        </div>
        {error != null && (
          <Alert variant="error" role="alert">
            {error}
          </Alert>
        )}
        <Button
          type="button"
          variant="submit"
          className="w-fit"
          disabled={accepting}
          onClick={() => void handleAccept()}
        >
          {accepting ? (
            <Spinner className="size-4" aria-hidden="true" />
          ) : (
            <Building2 className="size-4" aria-hidden="true" />
          )}
          {accepting
            ? localize('com_ui_organization_invite_accepting')
            : localize('com_ui_organization_invite_accept')}
        </Button>
      </>
    );
  }

  return (
    <WorkspaceShell
      title={localize('com_ui_organization_invite_title')}
      description={localize('com_ui_organization_invite_description')}
      icon={<Building2 className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div
        data-testid="organization-invite"
        className="mx-auto flex w-full max-w-lg flex-col gap-4 rounded-xl border border-border-light bg-surface-primary p-4"
      >
        {content}
      </div>
    </WorkspaceShell>
  );
}
