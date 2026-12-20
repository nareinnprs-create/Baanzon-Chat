import { useMemo, useState } from 'react';
import { Button, Input, Label } from '@librechat/client';
import { Controller, useWatch, useFormContext } from 'react-hook-form';
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Cpu,
  Eye,
  FileText,
  Rocket,
  UserRound,
  Wrench,
} from 'lucide-react';
import type { Agent } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { AgentForm } from '~/common';
import { ResolvedProviderIcon } from '~/components/Endpoints/ResolvedProviderIcon';
import { validateEmail, cn, renderAgentAvatar } from '~/utils';
import AgentCategorySelector from './AgentCategorySelector';
import { useLocalize, useAgentCapabilities } from '~/hooks';
import { useAgentFileEntries } from './Tools/hooks';
import { useAgentPanelContext } from '~/Providers';
import { useProviderIcon } from '~/hooks/Endpoint';
import ToolsSection from './Tools/ToolsSection';
import Instructions from './Instructions';
import FileContext from './FileContext';
import AgentAvatar from './AgentAvatar';
import { Panel } from '~/common';

const fieldClass = 'h-9';

type BuilderStepId = 'identity' | 'model' | 'instructions' | 'tools' | 'preview' | 'publish';

interface BuilderStep {
  id: BuilderStepId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STEP_LABEL_CLASS =
  'mb-1 block text-[11px] font-medium uppercase tracking-wide text-text-secondary';

export default function AgentConfig() {
  const localize = useLocalize();
  const methods = useFormContext<AgentForm>();
  const { setActivePanel, endpointsConfig, agentsConfig } = useAgentPanelContext();
  const { contextEnabled } = useAgentCapabilities(agentsConfig?.capabilities);

  const {
    control,
    formState: { errors },
  } = methods;
  const provider = useWatch({ control, name: 'provider' });
  const model = useWatch({ control, name: 'model' });
  const agent = useWatch({ control, name: 'agent' });
  const agent_id = useWatch({ control, name: 'id' });
  const name = useWatch({ control, name: 'name' });
  const description = useWatch({ control, name: 'description' });
  const instructions = useWatch({ control, name: 'instructions' });
  const category = useWatch({ control, name: 'category' });
  const tools = useWatch({ control, name: 'tools' });
  const skills = useWatch({ control, name: 'skills' });
  const skillsEnabled = useWatch({ control, name: 'skills_enabled' });
  const { contextFiles } = useAgentFileEntries();
  const [step, setStep] = useState<BuilderStepId>('identity');

  const providerValue = typeof provider === 'string' ? provider : provider?.value;
  const { provider: providerId, imageURL } = useProviderIcon({
    endpoint: providerValue as string,
    endpointsConfig,
  });

  const steps: BuilderStep[] = useMemo(
    () => [
      {
        id: 'identity',
        label: localize('com_ui_agent_step_identity' as TranslationKeys),
        icon: UserRound,
      },
      { id: 'model', label: localize('com_ui_model'), icon: Cpu },
      { id: 'instructions', label: localize('com_ui_instructions'), icon: FileText },
      { id: 'tools', label: localize('com_ui_tools'), icon: Wrench },
      { id: 'preview', label: localize('com_ui_preview'), icon: Eye },
      {
        id: 'publish',
        label: localize('com_ui_agent_step_publish' as TranslationKeys),
        icon: Rocket,
      },
    ],
    [localize],
  );

  const currentIndex = steps.findIndex((item) => item.id === step);

  const validationChecks = useMemo(() => {
    const toolCount = Array.isArray(tools) ? tools.filter(Boolean).length : 0;
    const skillCount =
      skillsEnabled === true && Array.isArray(skills) ? skills.filter(Boolean).length : 0;
    return {
      toolCount,
      skillCount,
      items: [
        {
          id: 'name',
          label: localize('com_ui_agent_name'),
          ok: Boolean(name?.trim()),
          message: errors.name?.message ?? localize('com_ui_agent_name_is_required'),
        },
        {
          id: 'model',
          label: localize('com_ui_model'),
          ok: Boolean(model),
          message: localize('com_agents_missing_provider_model'),
        },
        {
          id: 'instructions',
          label: localize('com_ui_instructions'),
          ok: Boolean(instructions?.trim()),
          message: localize('com_ui_field_required'),
        },
        {
          id: 'category',
          label: localize('com_ui_category'),
          ok: Boolean(category),
          message: localize('com_ui_field_required'),
        },
      ],
    };
  }, [
    category,
    errors.name?.message,
    instructions,
    localize,
    model,
    name,
    skills,
    skillsEnabled,
    tools,
  ]);

  const invalidChecks = validationChecks.items.filter((item) => !item.ok);

  const goToStep = (next: BuilderStepId) => setStep(next);
  const goPrev = () => {
    if (currentIndex > 0) {
      setStep(steps[currentIndex - 1].id);
    }
  };
  const goNext = () => {
    if (currentIndex < steps.length - 1) {
      setStep(steps[currentIndex + 1].id);
    }
  };

  const previewAgent = useMemo(
    () =>
      ({
        id: agent_id || 'preview',
        name: name || localize('com_ui_agent'),
        description: description ?? '',
        avatar: agent?.avatar ?? null,
      }) as Agent,
    [agent?.avatar, agent_id, description, localize, name],
  );

  const stepPanelClass = (id: BuilderStepId) => (step === id ? 'block' : 'hidden');

  return (
    <div className="h-auto pt-1">
      {/* Stepper */}
      <nav
        aria-label={localize('com_ui_agent_builder_steps' as TranslationKeys)}
        className="mb-3 rounded-xl border border-border-light bg-surface-secondary/60 p-2"
      >
        <div className="scrollbar-hide flex gap-1 overflow-x-auto">
          {steps.map((item, index) => {
            const Icon = item.icon;
            const active = item.id === step;
            const complete =
              (item.id === 'identity' && Boolean(name?.trim())) ||
              (item.id === 'model' && Boolean(model)) ||
              (item.id === 'instructions' && Boolean(instructions?.trim()));
            let badgeClass = 'bg-surface-tertiary text-text-secondary';
            if (active) {
              badgeClass = 'bg-surface-submit text-text-on-status';
            } else if (complete) {
              badgeClass = 'bg-status-success-subtle text-status-success';
            }
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => goToStep(item.id)}
                className={cn(
                  'flex min-w-fit flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                  active
                    ? 'bg-surface-primary text-text-primary shadow-sm ring-1 ring-border-medium'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <span
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold',
                    badgeClass,
                  )}
                  aria-hidden="true"
                >
                  {complete && !active ? <Check className="size-3" /> : index + 1}
                </span>
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
        <div
          className="mt-2 h-1 overflow-hidden rounded-full bg-surface-tertiary"
          role="progressbar"
          aria-label={localize('com_ui_agent_builder_progress' as TranslationKeys)}
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={currentIndex + 1}
        >
          <div
            className="h-full rounded-full bg-surface-submit transition-[width] duration-200"
            style={{ width: `${((currentIndex + 1) / steps.length) * 100}%` }}
          />
        </div>
      </nav>

      {/* 1. IDENTITY */}
      <section
        aria-label={localize('com_ui_agent_step_identity' as TranslationKeys)}
        className={stepPanelClass('identity')}
      >
        <div className="mb-3 mt-1 flex items-start gap-3">
          <div className="flex-shrink-0">
            <AgentAvatar avatar={agent?.['avatar'] ?? null} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Controller
              name="name"
              rules={{ required: localize('com_ui_agent_name_is_required') }}
              control={control}
              render={({ field }) => (
                <div className="flex flex-col">
                  <Label htmlFor="name" className={STEP_LABEL_CLASS}>
                    {localize('com_ui_agent_name')} <span className="text-text-destructive">*</span>
                  </Label>
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    maxLength={256}
                    className={cn(fieldClass, 'font-medium')}
                    id="name"
                    type="text"
                    placeholder={localize('com_agents_name_placeholder')}
                    aria-label={localize('com_ui_agent_name')}
                    aria-invalid={!!errors.name}
                    aria-describedby={errors.name ? 'agent-name-error' : undefined}
                  />
                  {errors.name && (
                    <div
                      id="agent-name-error"
                      className="mt-1 text-xs text-text-destructive"
                      role="alert"
                    >
                      {errors.name.message}
                    </div>
                  )}
                </div>
              )}
            />
            <Controller
              name="description"
              control={control}
              render={({ field }) => (
                <div className="flex flex-col">
                  <Label htmlFor="description" className={STEP_LABEL_CLASS}>
                    {localize('com_ui_agent_description')}{' '}
                    <span className="normal-case text-text-tertiary">
                      {localize('com_ui_optional')}
                    </span>
                  </Label>
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    maxLength={512}
                    className={fieldClass}
                    id="description"
                    type="text"
                    placeholder={localize('com_agents_description_placeholder')}
                    aria-label={localize('com_ui_agent_description')}
                  />
                </div>
              )}
            />
          </div>
        </div>

        <div className="mb-3 flex flex-col">
          <Label htmlFor="category-selector" className={STEP_LABEL_CLASS}>
            {localize('com_ui_category')} <span className="text-text-destructive">*</span>
          </Label>
          <AgentCategorySelector className="w-full rounded-lg" />
        </div>

        <div className="mb-3 flex flex-col gap-2 border-t border-border-light pt-3">
          <Label className={STEP_LABEL_CLASS}>{localize('com_ui_support_contact')}</Label>
          <div className="space-y-2">
            <Controller
              name="support_contact.name"
              control={control}
              rules={{
                minLength: {
                  value: 3,
                  message: localize('com_ui_support_contact_name_min_length', { minLength: 3 }),
                },
              }}
              render={({ field, fieldState: { error } }) => (
                <div className="flex flex-col">
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    className={cn(fieldClass, error && 'border-2 border-border-destructive')}
                    id="support-contact-name"
                    type="text"
                    placeholder={localize('com_ui_support_contact_name_placeholder')}
                    aria-label={localize('com_ui_support_contact_name')}
                    aria-invalid={error ? 'true' : 'false'}
                    aria-describedby={error ? 'support-contact-name-error' : undefined}
                  />
                  {error && (
                    <span
                      id="support-contact-name-error"
                      className="mt-1 text-xs text-text-destructive"
                      role="alert"
                      aria-live="polite"
                    >
                      {error.message}
                    </span>
                  )}
                </div>
              )}
            />
            <Controller
              name="support_contact.email"
              control={control}
              rules={{
                validate: (value) =>
                  validateEmail(value ?? '', localize('com_ui_support_contact_email_invalid')),
              }}
              render={({ field, fieldState: { error } }) => (
                <div className="flex flex-col">
                  <Input
                    {...field}
                    value={field.value ?? ''}
                    className={cn(fieldClass, error && 'border-2 border-border-destructive')}
                    id="support-contact-email"
                    type="email"
                    placeholder={localize('com_ui_support_contact_email_placeholder')}
                    aria-label={localize('com_ui_support_contact_email')}
                    aria-invalid={error ? 'true' : 'false'}
                    aria-describedby={error ? 'support-contact-email-error' : undefined}
                  />
                  {error && (
                    <span
                      id="support-contact-email-error"
                      className="mt-1 text-xs text-text-destructive"
                      role="alert"
                      aria-live="polite"
                    >
                      {error.message}
                    </span>
                  )}
                </div>
              )}
            />
          </div>
        </div>
      </section>

      {/* 2. MODEL */}
      <section aria-label={localize('com_ui_model')} className={stepPanelClass('model')}>
        <div className="mb-3 flex flex-col gap-1">
          <Label className={STEP_LABEL_CLASS}>
            {localize('com_ui_model')} <span className="text-text-destructive">*</span>
          </Label>
          <button
            id="provider"
            type="button"
            onClick={() => setActivePanel(Panel.model)}
            title={model || undefined}
            className={cn(
              'relative flex min-h-14 w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl border border-border-light bg-surface-secondary px-3 py-2 text-left text-sm transition-colors hover:border-border-heavy hover:bg-surface-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
            )}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border-light bg-surface-primary">
              {providerValue !== undefined ? (
                <ResolvedProviderIcon
                  provider={providerId}
                  imageURL={imageURL}
                  size={18}
                  className="h-4 w-4"
                />
              ) : (
                <Cpu className="size-4 text-text-secondary" aria-hidden="true" />
              )}
            </div>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                {providerValue || localize('com_ui_provider')}
              </span>
              <span className="truncate text-sm font-medium text-text-primary">
                {model != null && model ? model : localize('com_ui_select_model')}
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
          </button>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_agent_model_hint' as TranslationKeys)}
          </p>
        </div>
      </section>

      {/* 3. INSTRUCTIONS */}
      <section
        aria-label={localize('com_ui_instructions')}
        className={stepPanelClass('instructions')}
      >
        <Instructions />
      </section>

      {/* 4. TOOLS / SKILLS / MCP */}
      <section aria-label={localize('com_ui_tools')} className={stepPanelClass('tools')}>
        <ToolsSection agentId={agent_id} />

        {contextEnabled && (
          <div className="mb-3">
            <FileContext agent_id={agent_id} files={contextFiles} />
          </div>
        )}
      </section>

      {/* 5. PREVIEW */}
      <section aria-label={localize('com_ui_preview')} className={stepPanelClass('preview')}>
        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-border-light bg-surface-primary p-3">
            <div className="flex items-start gap-3">
              <div className="shrink-0 overflow-hidden rounded-full ring-1 ring-border-light">
                {renderAgentAvatar(previewAgent, { size: 'sm', showBorder: false })}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-text-primary">
                  {previewAgent.name}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">
                  {description || localize('com_agents_description_placeholder')}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-text-secondary">
                  <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5">
                    {model || localize('com_ui_select_model')}
                  </span>
                  {category && (
                    <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5">
                      {category}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border-light bg-surface-secondary/50 p-3">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_preview')}
            </p>
            <div className="flex flex-col gap-2 text-sm">
              <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-surface-submit px-3 py-2 text-text-on-status">
                {localize('com_ui_agent_preview_prompt' as TranslationKeys)}
              </div>
              <div className="flex max-w-[90%] items-start gap-2 rounded-2xl rounded-bl-sm border border-border-light bg-surface-primary px-3 py-2 text-text-primary">
                <Bot className="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed">
                  {instructions?.trim()
                    ? instructions.trim().slice(0, 240)
                    : localize('com_ui_agent_preview_placeholder' as TranslationKeys)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs text-text-secondary">
            <span className="rounded-lg border border-border-light bg-surface-secondary px-2 py-1">
              {localize('com_ui_tools_count', { count: validationChecks.toolCount })}
            </span>
            {validationChecks.skillCount > 0 && (
              <span className="flex items-center gap-1 rounded-lg border border-border-light bg-surface-secondary px-2 py-1">
                <span>{localize('com_ui_skills')}</span>
                <span className="font-medium text-text-primary">{validationChecks.skillCount}</span>
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 6. PUBLISH */}
      <section
        aria-label={localize('com_ui_agent_step_publish' as TranslationKeys)}
        className={stepPanelClass('publish')}
      >
        <div className="flex flex-col gap-3">
          <div
            className={cn(
              'rounded-xl border p-3',
              invalidChecks.length > 0
                ? 'border-status-warning-border bg-status-warning-subtle'
                : 'border-status-success-border bg-status-success-subtle',
            )}
          >
            <p className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              {invalidChecks.length > 0 ? (
                <CircleAlert className="size-4 text-status-warning" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4 text-status-success" aria-hidden="true" />
              )}
              {invalidChecks.length > 0
                ? localize('com_ui_agent_validation_title' as TranslationKeys)
                : localize('com_ui_agent_ready_title' as TranslationKeys)}
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_agent_publish_hint' as TranslationKeys)}
            </p>
          </div>

          <ul className="flex flex-col gap-1.5">
            {validationChecks.items.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-xs"
              >
                {item.ok ? (
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-status-success"
                    aria-hidden="true"
                  />
                ) : (
                  <CircleAlert
                    className="mt-0.5 size-4 shrink-0 text-status-warning"
                    aria-hidden="true"
                  />
                )}
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium text-text-primary">{item.label}</span>
                  {!item.ok && <span className="text-text-secondary">{item.message}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Step navigation */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border-light pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={goPrev}
          disabled={currentIndex === 0}
          className="gap-1"
          aria-label={localize('com_ui_prev')}
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          {localize('com_ui_prev')}
        </Button>
        <span className="text-[11px] text-text-secondary">{steps[currentIndex]?.label}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={goNext}
          disabled={currentIndex === steps.length - 1}
          className="gap-1"
          aria-label={localize('com_ui_next')}
        >
          {localize('com_ui_next')}
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
