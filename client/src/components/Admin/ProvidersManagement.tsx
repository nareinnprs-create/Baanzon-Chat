import { useMemo, useState } from 'react';
import { Plus, Server } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TAdminProvider, TAdminProviderTestResponse } from 'librechat-data-provider';
import type { AdminColumn } from './AdminDataTable';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from './index';
import {
  useAdminProvidersQuery,
  useTestAdminProviderMutation,
} from '~/data-provider/Admin/Providers';
import { useLocalize } from '~/hooks';

/**
 * Admin view for custom providers — the `endpoints.custom` block in
 * `baanzon.yaml`. Lists the deployment's configured upstreams (source:
 * config), lets an admin draft new ones (Add/Edit/Delete on the draft
 * list), and probes `{baseURL}/models` live through the server so a wrong
 * key or URL shows inline without sending anything through the browser.
 * Draft edits are materialized as a YAML fragment to copy into
 * `baanzon.yaml` — the deploy file stays the single source of truth.
 */

interface DraftProvider {
  name: string;
  baseURL: string;
  /** Empty when users provide their own key (USER_PROVIDED). */
  apiKey: string;
  headerName: string;
  staticModels: string;
  modelsFetch: boolean;
  iconLabel: string;
}

type ProviderRow =
  | { kind: 'configured'; provider: TAdminProvider }
  | { kind: 'draft'; provider: TAdminProvider; index: number };

const emptyDraft: DraftProvider = {
  name: '',
  baseURL: '',
  apiKey: '',
  headerName: '',
  staticModels: '',
  modelsFetch: false,
  iconLabel: '',
};

function draftToProvider(draft: DraftProvider, apiKeyPreview?: string): TAdminProvider {
  return {
    name: draft.name.trim(),
    baseURL: draft.baseURL.trim(),
    title: draft.name.trim(),
    apiKeyUserProvided: !draft.apiKey.trim(),
    apiKeyPreview: apiKeyPreview,
    provider: undefined,
    iconURL: draft.iconLabel.trim() || undefined,
    modelDisplayLabel: draft.iconLabel.trim() || undefined,
    headerName: draft.headerName.trim() || undefined,
    staticModels: draft.staticModels
      .split(',')
      .map((model) => model.trim())
      .filter(Boolean),
    modelsFetch: draft.modelsFetch,
  };
}

function providerToYAML(provider: TAdminProvider): string {
  const models = (provider.staticModels ?? []).map((name) => `        - name: ${name}`);
  const lines = [`    - name: ${provider.name}`, `      baseURL: ${provider.baseURL}`];
  if (provider.modelsFetch) {
    lines.push('      apiKey: ${CUSTOM_PROVIDER_API_KEY}');
    lines.push('      models:');
    if (models.length > 0) {
      lines.push('        default:');
      lines.push(...models);
    }
    lines.push('        fetch: true');
  } else {
    lines.push(`      apiKey: ${provider.apiKeyUserProvided ? 'USER_PROVIDED' : ''}`);
    lines.push('      models:');
    lines.push('        default:');
    lines.push(...models);
  }
  return lines.join('\n');
}

function TestResult({ result }: { result: TAdminProviderTestResponse | undefined }) {
  const localize = useLocalize();
  if (!result) {
    return null;
  }
  if (result.status === 'ok') {
    return (
      <p className="text-sm text-status-success" role="status">
        {`${localize('com_ui_providers_test_ok', { '0': String(result.count ?? 0) })}${result.models?.length ? `: ${result.models.join(', ')}` : ''}`}
      </p>
    );
  }
  if (result.status === 'unauthorized') {
    return (
      <p className="text-sm text-status-error" role="status">
        {result.error ?? localize('com_ui_providers_test_unauthorized')}
      </p>
    );
  }
  return (
    <p className="text-sm text-status-error" role="status">
      {result.error ?? localize('com_ui_providers_test_error')}
    </p>
  );
}

function ProviderActions({
  row,
  onTest,
  onEdit,
  onDelete,
}: {
  row: ProviderRow;
  onTest: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const localize = useLocalize();
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={onTest}>
        {localize('com_ui_providers_test')}
      </Button>
      {row.kind === 'draft' && onEdit != null && (
        <Button size="sm" variant="outline" onClick={onEdit}>
          {localize('com_ui_providers_edit')}
        </Button>
      )}
      {row.kind === 'draft' && onDelete != null && (
        <>
          <Button size="sm" variant="outline" onClick={() => setConfirmOpen(true)}>
            {localize('com_ui_providers_delete')}
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={localize('com_ui_providers_delete')}
            description={localizeKey(localize, 'com_ui_providers_delete_confirm')}
            confirmLabel={localize('com_ui_delete')}
            destructive
            onConfirm={() => {
              setConfirmOpen(false);
              onDelete();
            }}
          />
        </>
      )}
    </div>
  );
}

export default function ProvidersManagement() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const isAdmin = useIsAdmin();
  const [drafts, setDrafts] = useState<TAdminProvider[]>([]);
  const [editingDraftIndex, setEditingDraftIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftProvider>(emptyDraft);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [testPayload, setTestPayload] = useState<DraftProvider | null>(null);
  const [testKey, setTestKey] = useState('');

  const { data, isLoading, error, refetch } = useAdminProvidersQuery(isAdmin);
  const testProvider = useTestAdminProviderMutation();

  const configuredProviders = useMemo(() => data?.providers ?? [], [data]);
  const rows: ProviderRow[] = useMemo(
    () => [
      ...configuredProviders.map((provider) => ({ kind: 'configured' as const, provider })),
      ...drafts.map((provider, index) => ({ kind: 'draft' as const, provider, index })),
    ],
    [configuredProviders, drafts],
  );
  const generatedYAML = useMemo(() => {
    const blocks = drafts.map((provider) => providerToYAML(provider));
    if (blocks.length === 0) {
      return '';
    }
    return `endpoints:\n  custom:\n${blocks.join('\n')}`;
  }, [drafts]);

  const openAdd = () => {
    setEditingDraftIndex(null);
    setDraft(emptyDraft);
    setIsFormOpen(true);
  };

  const openEdit = (index: number) => {
    const provider = drafts[index];
    if (!provider) {
      return;
    }
    setEditingDraftIndex(index);
    setDraft({
      name: provider.name,
      baseURL: provider.baseURL ?? '',
      apiKey: '',
      headerName: provider.headerName ?? '',
      staticModels: (provider.staticModels ?? []).join(', '),
      modelsFetch: provider.modelsFetch,
      iconLabel: provider.modelDisplayLabel ?? '',
    });
    setIsFormOpen(true);
  };

  const saveDraft = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim() || !draft.baseURL.trim()) {
      return;
    }
    const provider = draftToProvider(draft, drafts[editingDraftIndex ?? -1]?.apiKeyPreview);
    setDrafts((previous) => {
      if (editingDraftIndex != null) {
        const next = [...previous];
        next[editingDraftIndex] = provider;
        return next;
      }
      return [...previous, provider];
    });
    setIsFormOpen(false);
    setEditingDraftIndex(null);
  };

  const openTest = (provider: TAdminProvider) => {
    testProvider.reset();
    setTestPayload({
      name: provider.name,
      baseURL: provider.baseURL ?? '',
      apiKey: '',
      headerName: provider.headerName ?? '',
      staticModels: '',
      modelsFetch: provider.modelsFetch,
      iconLabel: '',
    });
    setTestKey('');
  };

  const runTest = () => {
    if (!testPayload) {
      return;
    }
    if (!testKey.trim()) {
      showToast({
        message: String(localize('com_ui_providers_test_key_required')),
        status: 'error',
      });
      return;
    }
    testProvider.mutate(
      {
        baseURL: testPayload.baseURL,
        apiKey: testKey,
        headerName: testPayload.headerName || undefined,
        skipCache: true,
      },
      {
        onSuccess: () => {
          showToast({
            message: String(localize('com_ui_providers_test_complete')),
            status: 'success',
          });
        },
        onError: (testError) => {
          showToast({
            message:
              testError instanceof Error
                ? testError.message
                : String(localize('com_ui_providers_test_error')),
            status: 'error',
          });
        },
      },
    );
  };

  const columns: AdminColumn<ProviderRow>[] = [
    {
      id: 'name',
      header: localize('com_ui_name'),
      cell: ({ provider, kind }) => {
        let badge = localize('com_ui_providers_deployed_key');
        if (kind === 'draft') {
          badge = localize('com_ui_providers_draft_badge');
        } else if (provider.apiKeyUserProvided) {
          badge = localize('com_ui_providers_byo_key');
        }
        return (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate font-medium text-text-primary">{provider.name}</span>
            <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
              {badge}
            </span>
          </div>
        );
      },
    },
    {
      id: 'baseURL',
      header: localize('com_ui_providers_base_url'),
      cell: ({ provider }) => (
        <span className="truncate text-text-secondary">{provider.baseURL}</span>
      ),
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_actions'),
      cell: (row) => (
        <ProviderActions
          row={row}
          onTest={() => openTest(row.provider)}
          onEdit={row.kind === 'draft' ? () => openEdit(row.index) : undefined}
          onDelete={
            row.kind === 'draft'
              ? () => setDrafts((previous) => previous.filter((_, i) => i !== row.index))
              : undefined
          }
        />
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <>
      <AdminLayout
        title={localize('com_ui_providers')}
        description={localizeKey(localize, 'com_ui_providers_admin_desc')}
        icon={Server}
        isLoading={isLoading}
        loadingLabel={localize('com_ui_providers')}
        error={error != null ? localize('com_ui_error_connection') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        isEmpty={!isLoading && error == null && rows.length === 0}
        empty={<AdminEmptyState icon={Server} description={localize('com_ui_providers_empty')} />}
        actions={
          <Button size="sm" variant="outline" onClick={openAdd}>
            <Plus className="size-3.5" aria-hidden="true" />
            {localize('com_ui_providers_add')}
          </Button>
        }
        toolbar={
          <AdminToolbar
            ariaLabel={localize('com_ui_providers')}
            actions={
              generatedYAML ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedYAML);
                    showToast({
                      message: localize('com_ui_providers_copied'),
                      status: 'success',
                    });
                  }}
                >
                  {localize('com_ui_providers_copy')}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <AdminDataTable
          rows={rows}
          columns={columns}
          getRowId={(row) =>
            row.kind === 'configured'
              ? `configured-${row.provider.name}`
              : `draft-${row.index}-${row.provider.name}`
          }
          ariaLabel={localize('com_ui_providers')}
        />
        {generatedYAML && (
          <div className="space-y-2">
            <Label className="text-sm font-semibold text-text-primary">
              {localize('com_ui_providers_yaml_title')}
            </Label>
            <pre className="max-h-48 overflow-auto rounded-lg border border-border-light bg-surface-secondary p-3 text-xs text-text-primary">
              {generatedYAML}
            </pre>
          </div>
        )}
      </AdminLayout>

      {/* Add/Edit draft form */}
      <OGDialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <OGDialogTemplate
          title={
            editingDraftIndex != null
              ? localize('com_ui_providers_edit')
              : localize('com_ui_providers_add')
          }
          showCloseButton={true}
          className="w-11/12 max-w-lg"
          main={
            <form id="provider-draft-form" onSubmit={saveDraft} className="flex flex-col gap-4">
              <div className="space-y-2">
                <Label htmlFor="provider-name">{localize('com_ui_providers_name')}</Label>
                <Input
                  id="provider-name"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="provider-base-url">{localize('com_ui_providers_base_url')}</Label>
                <Input
                  id="provider-base-url"
                  type="url"
                  value={draft.baseURL}
                  onChange={(event) => setDraft({ ...draft, baseURL: event.target.value })}
                  placeholder="https://api.example.com/v1"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="provider-api-key">{localize('com_ui_providers_api_key')}</Label>
                <Input
                  id="provider-api-key"
                  type="password"
                  value={draft.apiKey}
                  onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
                />
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_providers_key_byo')}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="provider-header-name">
                  {localize('com_ui_providers_header_name')}{' '}
                  <span className="font-normal text-text-secondary">
                    {localize('com_ui_optional')}
                  </span>
                </Label>
                <Input
                  id="provider-header-name"
                  value={draft.headerName}
                  onChange={(event) => setDraft({ ...draft, headerName: event.target.value })}
                  placeholder="Authorization"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="provider-models">
                  {localize('com_ui_providers_models')}{' '}
                  <span className="font-normal text-text-secondary">
                    {localize('com_ui_providers_models_hint')}
                  </span>
                </Label>
                <Input
                  id="provider-models"
                  value={draft.staticModels}
                  onChange={(event) => setDraft({ ...draft, staticModels: event.target.value })}
                  placeholder="gpt-4o-mini, llama-3.1-70b"
                />
              </div>
              <div className="space-y-2">
                <Label>{localize('com_ui_providers_model_discovery')}</Label>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant={draft.modelsFetch ? 'outline' : 'submit'}
                    type="button"
                    aria-pressed={!draft.modelsFetch}
                    onClick={() => setDraft({ ...draft, modelsFetch: false })}
                  >
                    {localize('com_ui_providers_models_static')}
                  </Button>
                  <Button
                    size="sm"
                    variant={draft.modelsFetch ? 'submit' : 'outline'}
                    type="button"
                    aria-pressed={draft.modelsFetch}
                    onClick={() => setDraft({ ...draft, modelsFetch: true })}
                  >
                    {localize('com_ui_providers_models_fetch_alt')}
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="provider-icon-label">
                  {localize('com_ui_providers_icon_label')}{' '}
                  <span className="font-normal text-text-secondary">
                    {localize('com_ui_optional')}
                  </span>
                </Label>
                <Input
                  id="provider-icon-label"
                  value={draft.iconLabel}
                  onChange={(event) => setDraft({ ...draft, iconLabel: event.target.value })}
                />
              </div>
            </form>
          }
          buttons={
            <Button
              type="submit"
              form="provider-draft-form"
              variant="submit"
              disabled={!draft.name.trim() || !draft.baseURL.trim()}
            >
              {editingDraftIndex != null
                ? localize('com_ui_providers_edit')
                : localize('com_ui_providers_add')}
            </Button>
          }
        />
      </OGDialog>

      {/* Live probe dialog */}
      <OGDialog open={testPayload != null} onOpenChange={(open) => !open && setTestPayload(null)}>
        <OGDialogTemplate
          title={localize('com_ui_providers_test')}
          showCloseButton={true}
          className="w-11/12 max-w-md"
          main={
            <div className="flex flex-col gap-4">
              <p className="text-sm text-text-secondary">{testPayload?.baseURL}</p>
              <div className="space-y-2">
                <Label htmlFor="provider-test-key">{localize('com_ui_providers_api_key')}</Label>
                <Input
                  id="provider-test-key"
                  type="password"
                  value={testKey}
                  onChange={(event) => setTestKey(event.target.value)}
                />
              </div>
              <TestResult result={testProvider.data} />
            </div>
          }
          buttons={
            <Button
              variant="outline"
              onClick={runTest}
              disabled={testProvider.isLoading || !testKey.trim()}
            >
              {testProvider.isLoading ? (
                <Spinner className="size-4" aria-hidden="true" />
              ) : (
                localize('com_ui_providers_test')
              )}
            </Button>
          }
        />
      </OGDialog>
    </>
  );
}
