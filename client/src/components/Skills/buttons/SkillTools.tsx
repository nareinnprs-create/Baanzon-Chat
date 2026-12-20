import { useEffect, useState } from 'react';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  History,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  OGDialogTrigger,
  Spinner,
} from '@librechat/client';
import type { TSkill } from 'librechat-data-provider';
import type { TSkillVersionSnapshot } from '~/data-provider';
import type { DiffLineType } from '../utils/diff';
import { getSkillVersion, testSkillSample } from '~/data-provider';
import { diffLines } from '../utils/diff';
import { useLocalize } from '~/hooks';

function diffLineClass(type: DiffLineType): string {
  if (type === 'added') {
    return 'whitespace-pre-wrap bg-status-success-subtle text-status-success';
  }
  if (type === 'removed') {
    return 'whitespace-pre-wrap bg-status-error-subtle text-text-destructive';
  }
  return 'whitespace-pre-wrap text-text-secondary';
}

function diffLinePrefix(type: DiffLineType): string {
  if (type === 'added') {
    return '+ ';
  }
  if (type === 'removed') {
    return '- ';
  }
  return '  ';
}

function comparableSkillText(source: {
  name?: string | null;
  description?: string | null;
  allowedTools?: string[] | null;
  frontmatter?: Record<string, unknown> | null;
  body?: string | null;
}): string {
  const meta: string[] = [];
  if (source.name) {
    meta.push(`name: ${source.name}`);
  }
  if (source.description) {
    meta.push(`description: ${source.description}`);
  }
  if (source.allowedTools && source.allowedTools.length > 0) {
    meta.push(`allowed-tools: ${source.allowedTools.join(', ')}`);
  }
  if (source.frontmatter && Object.keys(source.frontmatter).length > 0) {
    meta.push(`frontmatter: ${JSON.stringify(source.frontmatter)}`);
  }
  return [...meta, source.body ?? ''].join('\n');
}

/**
 * Skill tools: a static test with an optional model sample run, and the version
 * history with diff preview and restore for the owner.
 */
export default function SkillTools({
  skillId,
  skill,
  canRestore,
}: {
  skillId: string;
  skill: TSkill;
  canRestore: boolean;
}) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const [testOpen, setTestOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [restoreError, setRestoreError] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [sampleInput, setSampleInput] = useState('');

  const test = useQuery({
    queryKey: ['skill-test', skillId],
    queryFn: () => dataService.testSkill(skillId),
    enabled: testOpen,
    retry: false,
  });

  const versions = useQuery({
    queryKey: ['skill-versions', skillId],
    queryFn: () => dataService.listSkillVersions(skillId),
    enabled: historyOpen,
    retry: false,
  });

  const snapshot = useQuery({
    queryKey: ['skill-version', skillId, selectedVersion],
    queryFn: () => getSkillVersion(skillId, selectedVersion as number),
    enabled: historyOpen && selectedVersion != null,
    retry: false,
  });

  const sample = useMutation({
    mutationFn: (input: string) => testSkillSample(skillId, input),
  });

  useEffect(() => {
    if (!historyOpen) {
      return;
    }
    const list = versions.data?.versions ?? [];
    if (list.length > 0 && selectedVersion == null) {
      setSelectedVersion(list[0].version);
    }
  }, [historyOpen, versions.data, selectedVersion]);

  const restore = async (version: number) => {
    setRestoring(version);
    setRestoreError(false);
    try {
      await dataService.restoreSkillVersion(skillId, version);
      await Promise.all([
        queryClient.invalidateQueries([QueryKeys.skill, skillId]),
        queryClient.invalidateQueries([QueryKeys.skills]),
        queryClient.invalidateQueries(['skill-versions', skillId]),
        queryClient.invalidateQueries(['skill-version', skillId]),
      ]);
    } catch {
      /** The dialog stays open so the list can be retried. */
      setRestoreError(true);
    } finally {
      setRestoring(null);
    }
  };

  const handleTestOpenChange = (open: boolean) => {
    setTestOpen(open);
    if (!open) {
      setSampleInput('');
      sample.reset();
    }
  };

  const handleHistoryOpenChange = (open: boolean) => {
    setHistoryOpen(open);
    if (!open) {
      setSelectedVersion(null);
      setRestoreError(false);
    }
  };

  const renderTestBody = () => {
    if (test.isLoading) {
      return (
        <div className="flex items-center justify-center py-6" role="status">
          <Spinner className="size-5 text-text-secondary" />
          <span className="sr-only">{localize('com_ui_loading')}</span>
        </div>
      );
    }
    if (test.isError || !test.data) {
      return (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-border-light bg-surface-secondary/50 p-3 text-sm text-text-secondary">
          <span className="flex items-center gap-2 text-text-destructive">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_skill_test_failed')}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void test.refetch()}
            disabled={test.isFetching}
          >
            <RotateCcw
              className={test.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'}
              aria-hidden="true"
            />
            {localize('com_ui_retry')}
          </Button>
        </div>
      );
    }
    const failed = test.data.checks.filter((check) => !check.ok).length;
    return (
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col gap-1.5 text-sm">
          {test.data.checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2"
            >
              {check.ok ? (
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-status-success"
                  aria-hidden="true"
                />
              ) : (
                <XCircle
                  className="mt-0.5 size-4 shrink-0 text-text-destructive"
                  aria-hidden="true"
                />
              )}
              <span className="text-text-primary">
                <span className="font-medium">{check.id}</span>
                {!check.ok && (
                  <span className="block text-xs text-text-secondary">{check.message}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span>{localize('com_ui_skill_test_files', { 0: test.data.fileCount })}</span>
          {failed === 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-status-success-subtle px-2 py-0.5 text-status-success">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {localize('com_ui_done')}
            </span>
          )}
        </p>
      </div>
    );
  };

  const renderSampleBody = () => (
    <div className="mt-4 flex flex-col gap-2 border-t border-border-light pt-4">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text-primary">
          {localize('com_ui_skill_sample_input')}
        </span>
        <textarea
          value={sampleInput}
          onChange={(event) => setSampleInput(event.target.value)}
          rows={3}
          data-testid="skill-sample-input"
          placeholder={localize('com_ui_skill_sample_placeholder')}
          className="w-full resize-y rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-xs text-text-primary placeholder:text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        />
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit gap-1.5"
        disabled={sample.isLoading || sampleInput.trim() === ''}
        onClick={() => sample.mutate(sampleInput)}
        data-testid="skill-sample-run"
      >
        {sample.isLoading ? (
          <Spinner className="size-3.5" />
        ) : (
          <FlaskConical className="size-3.5" aria-hidden="true" />
        )}
        {localize('com_ui_skill_run_sample')}
      </Button>
      {sample.isError && (
        <p className="text-xs text-text-destructive" role="alert">
          {localize('com_ui_skill_sample_failed')}
        </p>
      )}
      {sample.data?.output != null && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_ui_skill_sample_output')}
          </span>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-border-light bg-surface-secondary/50 p-3 font-mono text-xs text-text-primary">
            {sample.data.output}
          </pre>
        </div>
      )}
    </div>
  );

  const renderDiff = (versionSnapshot: TSkillVersionSnapshot) => {
    const lines = diffLines(
      comparableSkillText(versionSnapshot),
      comparableSkillText({
        name: skill.name,
        description: skill.description,
        allowedTools: skill.allowedTools ?? null,
        frontmatter: (skill.frontmatter as Record<string, unknown> | undefined) ?? null,
        body: skill.body,
      }),
    );
    const changed = lines.some((line) => line.type !== 'same');
    if (!changed) {
      return (
        <p className="rounded-lg border border-border-light bg-surface-secondary/50 p-3 text-xs text-text-secondary">
          {localize('com_ui_skill_no_diff')}
        </p>
      );
    }
    return (
      <div
        className="max-h-64 overflow-auto rounded-lg border border-border-light bg-surface-primary p-2 font-mono text-xs"
        data-testid="skill-version-diff"
      >
        {lines.map((line, index) => (
          <div key={`${index}-${line.type}`} className={diffLineClass(line.type)}>
            {diffLinePrefix(line.type)}
            {line.line === '' ? '\u00a0' : line.line}
          </div>
        ))}
      </div>
    );
  };

  const renderVersionsBody = () => {
    if (versions.isLoading) {
      return (
        <div className="flex items-center justify-center py-6" role="status">
          <Spinner className="size-5 text-text-secondary" />
          <span className="sr-only">{localize('com_ui_loading')}</span>
        </div>
      );
    }
    if (versions.isError) {
      return (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-border-light bg-surface-secondary/50 p-3 text-sm text-text-secondary">
          <span className="flex items-center gap-2 text-text-destructive">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            {localize('com_ui_skill_version_load_failed')}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void versions.refetch()}
            disabled={versions.isFetching}
          >
            <RotateCcw
              className={versions.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'}
              aria-hidden="true"
            />
            {localize('com_ui_retry')}
          </Button>
        </div>
      );
    }
    const list = versions.data?.versions ?? [];
    if (list.length === 0) {
      return <p className="text-sm text-text-secondary">{localize('com_ui_skill_no_versions')}</p>;
    }
    const currentVersion = versions.data?.currentVersion;
    return (
      <div className="flex flex-col gap-3 text-sm">
        <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1">
          {list.map((entry) => {
            const title = entry.displayTitle || entry.name;
            const label = title ? `v${entry.version} · ${title}` : `v${entry.version}`;
            const isCurrent = entry.version === currentVersion;
            const canRestoreEntry = canRestore && !isCurrent;
            const selected = selectedVersion === entry.version;
            return (
              <li
                key={entry.version}
                className={[
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors',
                  selected
                    ? 'border-border-heavy bg-surface-hover'
                    : 'border-border-light bg-surface-primary',
                ].join(' ')}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedVersion(entry.version)}
                  data-testid={`skill-version-${entry.version}`}
                  className={[
                    'flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                    selected ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary',
                  ].join(' ')}
                >
                  <span className="truncate">{label}</span>
                  {isCurrent && (
                    <span className="shrink-0 rounded-full bg-status-success-subtle px-2 py-0.5 text-[11px] font-medium text-status-success">
                      {localize('com_ui_skill_current_version')}
                    </span>
                  )}
                </button>
                {canRestoreEntry && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    disabled={restoring != null}
                    onClick={() => void restore(entry.version)}
                    data-testid={`skill-restore-${entry.version}`}
                  >
                    {localize('com_ui_skill_restore')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>

        {restoreError && (
          <p className="text-xs text-text-destructive" role="alert">
            {localize('com_ui_skill_update_error')}
          </p>
        )}

        {selectedVersion != null && (
          <div className="flex flex-col gap-2 border-t border-border-light pt-3">
            {snapshot.isLoading && (
              <div className="flex items-center justify-center py-4" role="status">
                <Spinner className="size-5 text-text-secondary" />
                <span className="sr-only">{localize('com_ui_loading')}</span>
              </div>
            )}
            {snapshot.isError && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-text-destructive">
                <span>{localize('com_ui_skill_version_load_failed')}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => void snapshot.refetch()}
                >
                  {localize('com_ui_retry')}
                </Button>
              </div>
            )}
            {snapshot.data && renderDiff(snapshot.data)}
            {canRestore && selectedVersion !== currentVersion && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                disabled={restoring != null}
                onClick={() => void restore(selectedVersion)}
                data-testid="skill-restore-selected"
              >
                {localize('com_ui_skill_restore_version')}
              </Button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex items-center gap-1.5">
      <OGDialog open={testOpen} onOpenChange={handleTestOpenChange}>
        <OGDialogTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={localize('com_ui_skill_test')}
            data-testid="skill-test-button"
          >
            <FlaskConical className="size-5" aria-hidden="true" />
          </Button>
        </OGDialogTrigger>
        <OGDialogContent className="w-[calc(100vw-1.5rem)] max-w-lg">
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_skill_test')}</OGDialogTitle>
          </OGDialogHeader>
          {renderTestBody()}
          {renderSampleBody()}
        </OGDialogContent>
      </OGDialog>

      <OGDialog open={historyOpen} onOpenChange={handleHistoryOpenChange}>
        <OGDialogTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={localize('com_ui_skill_history')}
            data-testid="skill-history-button"
          >
            <History className="size-5" aria-hidden="true" />
          </Button>
        </OGDialogTrigger>
        <OGDialogContent className="w-[calc(100vw-1.5rem)] max-w-lg">
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_skill_history')}</OGDialogTitle>
          </OGDialogHeader>
          {renderVersionsBody()}
        </OGDialogContent>
      </OGDialog>
    </div>
  );
}
