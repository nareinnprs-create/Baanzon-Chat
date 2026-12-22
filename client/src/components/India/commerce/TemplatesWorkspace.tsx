import { useState, type FormEvent } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { TemplateItem } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  ResultBlock,
  SectionCard,
  StatusBadge,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

interface TemplateFieldDef {
  key: string;
  label: string;
  required?: boolean;
  placeholder?: string;
}

function templateFields(template: TemplateItem): TemplateFieldDef[] {
  const fields = template.fields;
  if (Array.isArray(fields)) {
    return fields.flatMap((field): TemplateFieldDef[] => {
      if (typeof field === 'string') {
        return [{ key: field, label: field }];
      }
      if (field != null && typeof field === 'object') {
        const record = field as Record<string, unknown>;
        const key = record.key ?? record.name ?? record.id;
        if (typeof key !== 'string' || key === '') {
          return [];
        }
        return [
          {
            key,
            label: typeof record.label === 'string' ? record.label : key,
            required: record.required === true,
            placeholder: typeof record.placeholder === 'string' ? record.placeholder : undefined,
          },
        ];
      }
      return [];
    });
  }
  if (fields != null && typeof fields === 'object') {
    return Object.keys(fields as Record<string, unknown>).map((key) => ({ key, label: key }));
  }
  return [];
}

function templateTitle(template: TemplateItem): string {
  return template.title ?? template.name ?? template.id;
}

function templateBody(template: TemplateItem): string {
  const body = template.body ?? template.content ?? template.description ?? '';
  return typeof body === 'string' ? body : JSON.stringify(body);
}

export default function TemplatesWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [role, setRole] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [applyResult, setApplyResult] = useState<unknown>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  const templatesQuery = useQuery(
    ['india', 'templates', { q: q.trim(), category: category.trim(), role: role.trim() }],
    () =>
      indiaApi.getTemplates({
        q: q.trim(),
        category: category.trim(),
        role: role.trim(),
      }),
    { staleTime: 30_000, keepPreviousData: true },
  );

  const templates = templatesQuery.data?.templates ?? [];
  const selected = templates.find((template) => template.id === selectedId) ?? null;
  const selectedFields = selected != null ? templateFields(selected) : [];

  const applyMutation = useMutation(
    (payload: { id: string; fields: Record<string, string> }) =>
      indiaApi.applyTemplate(payload.id, payload.fields),
    {
      onSuccess: (response) => {
        setApplyResult(response.result ?? response);
        setApplyError(null);
      },
      onError: (error) => {
        setApplyResult(null);
        setApplyError(
          errorMessage(error, l('com_ui_india_templates_apply_error', 'Could not apply template.')),
        );
      },
    },
  );

  const handleSelect = (template: TemplateItem) => {
    setSelectedId(template.id);
    setFields({});
    setApplyResult(null);
    setApplyError(null);
  };

  const handleApply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selected == null) {
      return;
    }
    applyMutation.mutate({ id: selected.id, fields });
  };

  return (
    <WorkspaceShell
      title={l('com_ui_india_templates_title', 'Templates')}
      description={l(
        'com_ui_india_templates_description',
        'Find ready-made templates for Indian roles and workflows, preview the body and apply with your details.',
      )}
      icon={<LayoutTemplate className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard title={l('com_ui_india_templates_browse_title', 'Browse templates')}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-templates-q" className="text-xs text-text-secondary">
                {l('com_ui_india_templates_search_label', 'Search templates')}
              </Label>
              <Input
                id="india-templates-q"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder={l(
                  'com_ui_india_templates_search_placeholder',
                  'e.g. invoice reminder',
                )}
              />
            </div>
            <div className="flex min-w-[8rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-templates-category" className="text-xs text-text-secondary">
                {l('com_ui_india_templates_category_label', 'Category')}
              </Label>
              <Input
                id="india-templates-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              />
            </div>
            <div className="flex min-w-[8rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-templates-role" className="text-xs text-text-secondary">
                {l('com_ui_india_templates_role_label', 'Role')}
              </Label>
              <Input
                id="india-templates-role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
              />
            </div>
          </div>

          {templatesQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_templates_loading', 'Loading templates...')} />
          ) : templatesQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                templatesQuery.error,
                l('com_ui_india_templates_error', 'Could not load templates.'),
              )}
              onRetry={() => void templatesQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : templates.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_templates_empty', 'No templates match these filters.')}
            </EmptyMessage>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {templates.map((template) => {
                const active = template.id === selectedId;
                return (
                  <li key={template.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelect(template)}
                      className={`flex w-full flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary ${
                        active
                          ? 'border-border-medium bg-surface-tertiary'
                          : 'border-border-light bg-surface-secondary hover:bg-surface-hover'
                      }`}
                    >
                      <span className="text-sm font-semibold text-text-primary">
                        {templateTitle(template)}
                      </span>
                      {template.description != null && template.description !== '' && (
                        <span className="text-xs text-text-secondary">{template.description}</span>
                      )}
                      <span className="flex flex-wrap gap-1.5">
                        {template.category != null && (
                          <StatusBadge tone="info">{template.category}</StatusBadge>
                        )}
                        {template.role != null && (
                          <StatusBadge tone="neutral">{template.role}</StatusBadge>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        {selected != null && (
          <SectionCard
            title={l('com_ui_india_templates_preview_title', 'Template preview')}
            description={templateTitle(selected)}
          >
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-border-light bg-surface-secondary p-3 font-sans text-sm text-text-primary">
              {templateBody(selected)}
            </pre>
            <form
              onSubmit={handleApply}
              className="flex flex-col gap-2 border-t border-border-light pt-3"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {l('com_ui_india_templates_fields_title', 'Fill in fields')}
              </h3>
              {selectedFields.length === 0 ? (
                <EmptyMessage>
                  {l('com_ui_india_templates_no_fields', 'No fields required for this template.')}
                </EmptyMessage>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {selectedFields.map((field) => {
                    const id = `india-template-field-${field.key}`;
                    return (
                      <div key={field.key} className="flex flex-col gap-1">
                        <Label htmlFor={id} className="text-xs text-text-secondary">
                          {field.label}
                          {field.required === true ? ' *' : ''}
                        </Label>
                        <Input
                          id={id}
                          value={fields[field.key] ?? ''}
                          placeholder={field.placeholder}
                          onChange={(event) =>
                            setFields((prev) => ({ ...prev, [field.key]: event.target.value }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              )}
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={applyMutation.isLoading}
                className="self-start"
              >
                {l('com_ui_india_templates_apply_button', 'Apply template')}
              </Button>
            </form>
            {applyError != null && <ErrorAlert message={applyError} />}
          </SectionCard>
        )}

        {applyResult != null && (
          <ResultBlock
            title={l('com_ui_india_templates_result_title', 'Applied template')}
            value={applyResult}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
