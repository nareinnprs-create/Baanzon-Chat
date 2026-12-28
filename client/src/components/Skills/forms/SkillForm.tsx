import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm, Controller, FormProvider } from 'react-hook-form';
import { Info, AlertTriangle, FileText, Settings2 } from 'lucide-react';
import {
  Label,
  Input,
  Button,
  Skeleton,
  TextareaAutosize,
  useToastContext,
} from '@librechat/client';
import {
  InvocationMode,
  SKILL_NAME_PATTERN,
  SKILL_NAME_MAX_LENGTH,
  SKILL_DESCRIPTION_MAX_LENGTH,
} from 'librechat-data-provider';
import type { TSkill, TSkillWarning, TUpdateSkillPayload } from 'librechat-data-provider';
import { useGetSkillQuery, useUpdateSkillMutation } from '~/data-provider';
import { useLocalize, useSkillPermissions } from '~/hooks';
import { invocationModeFrontmatter, invocationModeOf } from '../utils/invocationMode';
import InvocationModePicker from './InvocationModePicker';
import SkillContentEditor from './SkillContentEditor';
import CategorySelector from './CategorySelector';
import DeleteSkill from '../dialogs/DeleteSkill';
import { ShareSkill } from '../buttons';
import { cn } from '~/utils';

interface SkillFormValues {
  name: string;
  description: string;
  body: string;
  category: string;
  invocationMode: InvocationMode;
}

interface SkillFormProps {
  skillId: string;
}

function toValues(skill: TSkill | undefined): SkillFormValues | undefined {
  if (!skill) {
    return undefined;
  }
  return {
    name: skill.name,
    description: skill.description,
    body: skill.body ?? '',
    category: skill.category ?? '',
    invocationMode: invocationModeOf(skill),
  };
}

const FIELD_LABEL_CLASS = 'mb-1.5 block text-xs font-medium text-text-secondary';

export default function SkillForm({ skillId }: SkillFormProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { showToast } = useToastContext();
  const [warnings, setWarnings] = useState<TSkillWarning[] | null>(null);

  const skillQuery = useGetSkillQuery(skillId);
  const skill = skillQuery.data;
  const permissions = useSkillPermissions(skill);

  const values = useMemo(() => toValues(skill), [skill]);
  const [isEditingContent, setIsEditingContent] = useState(false);

  const methods = useForm<SkillFormValues>({
    defaultValues: {
      name: '',
      description: '',
      body: '',
      category: '',
      invocationMode: InvocationMode.auto,
    },
    values,
    mode: 'onChange',
  });
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { isDirty, isValid, isSubmitting, errors },
  } = methods;

  useEffect(() => {
    setWarnings(null);
  }, [skillId]);

  const updateSkill = useUpdateSkillMutation({
    onSuccess: (updated) => {
      showToast({
        status: updated.warnings && updated.warnings.length > 0 ? 'warning' : 'success',
        message: localize('com_ui_skill_updated'),
      });
      setWarnings(updated.warnings ?? null);
      reset(toValues(updated));
    },
    onError: (error: unknown) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        showToast({ status: 'warning', message: localize('com_ui_skill_update_conflict') });
        skillQuery.refetch();
        return;
      }
      const message =
        (error as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        localize('com_ui_skill_update_error');
      showToast({ status: 'error', message });
    },
  });

  // `useCallback` would be a no-op: `updateSkill` is a React Query mutation
  // result with an unstable identity, and `handleSubmit` doesn't use
  // `onSubmit` as a memo dependency.
  const onSubmit = (data: SkillFormValues) => {
    if (!skill || updateSkill.isLoading) {
      return;
    }
    const trimmedName = data.name.trim();
    if (!SKILL_NAME_PATTERN.test(trimmedName)) {
      setError('name', { message: localize('com_ui_skill_name_invalid') });
      return;
    }
    const payload: TUpdateSkillPayload = {
      name: trimmedName,
      description: data.description.trim(),
      body: data.body,
      category: data.category || undefined,
      frontmatter: {
        ...(skill.frontmatter ?? {}),
        ...invocationModeFrontmatter(data.invocationMode),
      },
    };
    updateSkill.mutate({
      id: skill._id,
      expectedVersion: skill.version,
      payload,
    });
  };

  if (skillQuery.isLoading || permissions.isLoading) {
    return (
      <div className="flex w-full flex-col gap-4" role="status" aria-live="polite">
        <span className="sr-only">{localize('com_ui_loading')}</span>
        <Skeleton className="h-10 w-72 rounded-lg" />
        <div className="rounded-xl border border-border-light p-4">
          <Skeleton className="mb-3 h-4 w-24" />
          <Skeleton className="mb-3 h-20 w-full" />
          <Skeleton className="h-9 w-48" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (skillQuery.isError || !skill) {
    return (
      <div className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border-medium px-4 py-10 text-center text-sm text-text-secondary">
        <FileText className="size-7 text-text-tertiary" aria-hidden="true" />
        <p className="font-medium text-text-primary">{localize('com_ui_skill_not_found')}</p>
        <p>{localize('com_ui_skill_not_found_description')}</p>
      </div>
    );
  }

  const readOnly = !permissions.canEdit;
  const saveDisabled = !isDirty || !isValid || isSubmitting || updateSkill.isLoading;

  return (
    <FormProvider {...methods}>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex w-full flex-col gap-4"
        aria-label={localize('com_ui_skill_edit_title')}
      >
        <h1 className="sr-only">{localize('com_ui_skill_edit_title')}</h1>

        {/* Header row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Controller
              name="name"
              control={control}
              rules={{
                required: localize('com_ui_skill_name_required'),
                pattern: {
                  value: SKILL_NAME_PATTERN,
                  message: localize('com_ui_skill_name_invalid'),
                },
                maxLength: {
                  value: SKILL_NAME_MAX_LENGTH,
                  message: localize('com_ui_skill_name_too_long', {
                    0: String(SKILL_NAME_MAX_LENGTH),
                  }),
                },
              }}
              render={({ field }) => (
                <div className="relative flex w-full flex-col">
                  <Input
                    {...field}
                    id="skill-name"
                    type="text"
                    readOnly={readOnly}
                    className="peer w-full border border-border-medium p-2 text-2xl font-semibold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                    placeholder=" "
                    tabIndex={0}
                    aria-label={localize('com_ui_name')}
                    aria-required="true"
                    aria-invalid={errors.name ? 'true' : 'false'}
                    aria-describedby={errors.name ? 'skill-name-error' : undefined}
                  />
                  <label
                    htmlFor="skill-name"
                    className="pointer-events-none absolute -top-1 left-3 origin-[0] translate-y-3 scale-100 rounded bg-presentation px-1 text-base text-text-secondary transition-transform duration-200 peer-placeholder-shown:translate-y-3 peer-placeholder-shown:scale-100 peer-focus:-translate-y-2 peer-focus:scale-75 peer-focus:text-text-primary peer-[:not(:placeholder-shown)]:-translate-y-2 peer-[:not(:placeholder-shown)]:scale-75"
                  >
                    {localize('com_ui_name')}*
                  </label>
                  <div
                    id="skill-name-error"
                    className={cn(
                      'mt-1 w-56 text-sm text-text-destructive',
                      errors.name ? 'visible h-auto' : 'invisible h-0',
                    )}
                    role={errors.name ? 'alert' : undefined}
                  >
                    {errors.name ? errors.name.message : ' '}
                  </div>
                </div>
              )}
            />
            <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 font-medium text-text-primary">
                {localize('com_ui_skill_version', { 0: String(skill.version) })}
              </span>
              <span className="truncate">{skill.authorName}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <CategorySelector />
            <ShareSkill skill={skill} />
            {permissions.canDelete && (
              <DeleteSkill
                skillId={skill._id}
                skillName={skill.name}
                onDelete={() => navigate('/skills', { replace: true })}
              />
            )}
          </div>
        </div>

        {readOnly && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-xl border border-status-warning-border bg-status-warning-subtle p-3 text-sm text-status-warning"
          >
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{localize('com_ui_skill_no_edit_permission')}</span>
          </div>
        )}

        {warnings && warnings.length > 0 && (
          <div
            role="alert"
            className="flex flex-col gap-1 rounded-xl border border-status-warning-border bg-status-warning-subtle p-3 text-sm text-status-warning"
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="size-4" aria-hidden="true" />
              {localize('com_ui_skill_warnings')}
            </div>
            <ul className="ml-6 list-disc">
              {warnings.map((w) => (
                <li key={`${w.field}:${w.code}`}>{w.message}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Basics card */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
            <Settings2 className="size-3.5" aria-hidden="true" />
            {localize('com_ui_details')}
          </div>
          <Controller
            name="invocationMode"
            control={control}
            render={({ field }) => (
              <InvocationModePicker
                value={field.value}
                onChange={(mode) => {
                  if (!readOnly) {
                    field.onChange(mode);
                  }
                }}
              />
            )}
          />
          <Controller
            name="description"
            control={control}
            rules={{
              required: localize('com_ui_skill_description_required'),
              maxLength: {
                value: SKILL_DESCRIPTION_MAX_LENGTH,
                message: localize('com_ui_skill_description_too_long', {
                  0: String(SKILL_DESCRIPTION_MAX_LENGTH),
                }),
              },
            }}
            render={({ field }) => (
              <div className="flex flex-col">
                <Label htmlFor="skill-description" className={FIELD_LABEL_CLASS}>
                  {localize('com_ui_description')}
                  <span className="ml-0.5 text-text-destructive">*</span>
                </Label>
                <TextareaAutosize
                  {...field}
                  id="skill-description"
                  readOnly={readOnly}
                  minRows={2}
                  maxRows={6}
                  aria-label={localize('com_ui_description')}
                  aria-invalid={errors.description ? 'true' : 'false'}
                  aria-describedby={errors.description ? 'skill-description-error' : undefined}
                  className="w-full resize-none rounded-xl border border-border-medium bg-surface-primary p-3 text-sm text-text-primary placeholder:text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                />
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_skill_description_field_hint')}
                </p>
                {errors.description && (
                  <p
                    id="skill-description-error"
                    className="mt-1 text-sm text-text-destructive"
                    role="alert"
                  >
                    {errors.description.message}
                  </p>
                )}
              </div>
            )}
          />
        </section>

        {/* Instructions card */}
        <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
            <FileText className="size-3.5" aria-hidden="true" />
            {localize('com_ui_skill_instructions')}
          </div>
          <SkillContentEditor
            name="body"
            isEditing={isEditingContent}
            setIsEditing={setIsEditingContent}
          />
        </section>

        {!readOnly && (
          <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-border-light bg-presentation/95 py-3 backdrop-blur">
            <Button
              type="button"
              variant="outline"
              onClick={() => reset(values)}
              disabled={!isDirty}
              className={cn(!isDirty && 'opacity-50')}
            >
              {localize('com_ui_reset')}
            </Button>
            <Button
              type="submit"
              disabled={saveDisabled}
              aria-disabled={saveDisabled || undefined}
              className={cn('w-full sm:w-auto', saveDisabled && 'opacity-50')}
            >
              {localize('com_ui_save')}
            </Button>
          </div>
        )}
      </form>
    </FormProvider>
  );
}
