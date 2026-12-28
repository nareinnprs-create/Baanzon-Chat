import React, { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { Button, TooltipAnchor } from '@librechat/client';
import { User, Pencil, Calendar, EarthIcon, FileText } from 'lucide-react';
import type { TSkill } from 'librechat-data-provider';
import { useLocalize, useAuthContext, useSkillPermissions, useSkillActiveState } from '~/hooks';
import SkillMarkdownRenderer from './SkillMarkdownRenderer';
import PublishSkillButton from '../marketplace/PublishSkillButton';
import { ShareSkill, SkillToggle } from '../buttons';
import DeleteSkill from '../dialogs/DeleteSkill';
import SkillTools from '../buttons/SkillTools';
import { parseFrontmatter } from '../utils';
import ViewToggle from './ViewToggle';

interface SkillDetailProps {
  skill: TSkill;
  onEdit?: () => void;
  onDelete?: () => void;
}

const SKIP_KEYS = new Set(['name', 'description']);

export default function SkillDetail({ skill, onEdit, onDelete }: SkillDetailProps) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const permissions = useSkillPermissions(skill);
  const { isActive, toggle } = useSkillActiveState();
  const [viewMode, setViewMode] = useState<'rendered' | 'source'>('rendered');
  const skillEnabled = isActive(skill);

  const isPublic = skill.isPublic === true;
  const isShared = skill.author !== user?.id && Boolean(skill.authorName);
  const addedBy = isShared ? skill.authorName : localize('com_ui_you');
  const updatedDate = skill.updatedAt
    ? format(new Date(skill.updatedAt), 'MMM d, yyyy')
    : undefined;

  const { fields: frontmatterFields, body: cleanBody } = useMemo(
    () => parseFrontmatter(skill.body ?? '', SKIP_KEYS),
    [skill.body],
  );

  return (
    <article
      className="mx-auto flex h-full w-full min-w-0 max-w-5xl flex-col gap-4 overflow-y-auto px-4 pb-8 sm:px-6"
      aria-label={skill.name}
    >
      {/* Header card */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border-light bg-surface-primary p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              className="truncate text-xl font-semibold tracking-tight text-text-primary"
              title={skill.name}
            >
              {skill.name}
            </h2>
            {isPublic && (
              <TooltipAnchor
                description={localize('com_ui_skill_sr_public')}
                side="top"
                render={
                  <EarthIcon
                    className="size-5 shrink-0 text-accent-primary"
                    aria-label={localize('com_ui_skill_sr_public')}
                  />
                }
              />
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
            <span className="flex items-center gap-1">
              <User className="size-3" aria-hidden="true" />
              {addedBy}
            </span>
            {updatedDate && (
              <span className="flex items-center gap-1">
                <Calendar className="size-3" aria-hidden="true" />
                {updatedDate}
              </span>
            )}
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
            {skill.description}
          </p>
        </div>

        {/* Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SkillToggle enabled={skillEnabled} onChange={() => toggle(skill)} />
          <SkillTools skillId={skill._id} skill={skill} canRestore={permissions.canEdit} />
          <ShareSkill skill={skill} />
          {permissions.canEdit && <PublishSkillButton skillId={skill._id} />}
          {permissions.canEdit && onEdit && (
            <TooltipAnchor
              description={localize('com_ui_edit')}
              side="bottom"
              render={
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9 border-border-medium"
                  aria-label={localize('com_ui_edit')}
                  onClick={onEdit}
                >
                  <Pencil className="size-5" aria-hidden="true" />
                </Button>
              }
            />
          )}
          {permissions.canDelete && onDelete && (
            <DeleteSkill skillId={skill._id} skillName={skill.name} onDelete={onDelete} />
          )}
        </div>
      </div>

      {/* Description / content card */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl border border-border-light bg-surface-primary p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
            <FileText className="size-3.5" aria-hidden="true" />
            {localize('com_ui_description')}
          </h3>
          <ViewToggle viewMode={viewMode} setViewMode={setViewMode} />
        </div>

        {viewMode === 'rendered' && frontmatterFields.length > 0 && (
          <div className="grid grid-cols-[max-content_1fr] items-baseline gap-x-6 gap-y-1.5 rounded-xl border border-border-light bg-surface-secondary/50 px-3 py-2">
            {frontmatterFields.map(({ key, value }) => (
              <React.Fragment key={key}>
                <span className="text-xs text-text-secondary">{key}</span>
                <span className="break-words text-sm text-text-primary">{value}</span>
              </React.Fragment>
            ))}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto">
          {viewMode === 'rendered' ? (
            <SkillMarkdownRenderer
              content={cleanBody}
              skillId={skill._id}
              currentFilePath="SKILL.md"
            />
          ) : (
            <pre className="whitespace-pre-wrap rounded-xl border border-border-light bg-surface-secondary/40 p-3 font-mono text-sm leading-relaxed text-text-primary">
              {skill.body ?? ''}
            </pre>
          )}
        </div>
      </div>
    </article>
  );
}
