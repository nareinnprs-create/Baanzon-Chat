import { useEffect, useState } from 'react';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { CheckCircle2, FlaskConical, History, XCircle } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
    return 'whitespace-pre-wrap text-status-success';
  }
  if (type === 'removed') {
    return 'whitespace-pre-wrap text-text-destructive';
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
    }
  };

  const renderTestBody = () => {
    if (test.isLoading) {
      return <Spinner className="size-5" />;
    }
    if (!test.data) {
      return <p className="text-sm text-text-secondary">{localize('com_ui_skill_test_failed')}</p>;
    }
    return (
      <ul className="flex flex-col gap-2 text-sm">
        {test.data.checks.map((check) => (
          <li key={check.id} className="flex items-start gap-2">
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
        <li className="text-xs text-text-secondary">
          {localize('com_ui_skill_test_files', { 0: test.data.fileCount })}
        </li>
      </ul>
    );
  };

  const renderSampleBody = () => (
    <div className="mt-3 flex flex-col gap-2 border-t border-border-light pt-3">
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
          className="w-full rounded-md border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-primary"
        />
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={sample.isLoading || sampleInput.trim() === ''}
        onClick={() => sample.mutate(sampleInput)}
        data-testid="skill-sample-run"
      >
        {localize('com_ui_skill_run_sample')}
      </Button>
      {sample.isLoading && <Spinner className="size-5" />}
      {sample.isError && (
        <p className="text-xs text-text-destructive">{localize('com_ui_skill_sample_failed')}</p>
      )}
      {sample.data?.output != null && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_ui_skill_sample_output')}
          </span>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md border border-border-light p-2 font-mono text-xs text-text-primary">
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
      return <p className="text-xs text-text-secondary">{localize('com_ui_skill_no_diff')}</p>;
    }
    return (
      <div
        className="max-h-64 overflow-auto rounded-md border border-border-light p-2 font-mono text-xs"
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
      return <Spinner className="size-5" />;
    }
    const list = versions.data?.versions ?? [];
    if (list.length === 0) {
      return <p className="text-sm text-text-secondary">{localize('com_ui_skill_no_versions')}</p>;
    }
    const currentVersion = versions.data?.currentVersion;
    return (
      <div className="flex flex-col gap-3 text-sm">
        <ul className="flex flex-col gap-2">
          {list.map((entry) => {
            const title = entry.displayTitle || entry.name;
            const label = title ? `v${entry.version} · ${title}` : `v${entry.version}`;
            const isCurrent = entry.version === currentVersion;
            const canRestoreEntry = canRestore && !isCurrent;
            return (
              <li key={entry.version} className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-pressed={selectedVersion === entry.version}
                  onClick={() => setSelectedVersion(entry.version)}
                  data-testid={`skill-version-${entry.version}`}
                  className={
                    selectedVersion === entry.version
                      ? 'flex items-center gap-2 rounded-md border border-border-heavy bg-surface-hover px-2 py-1 text-text-primary'
                      : 'flex items-center gap-2 rounded-md border border-border-light px-2 py-1 text-text-secondary'
                  }
                >
                  <span>{label}</span>
                  {isCurrent && (
                    <span className="rounded bg-surface-hover px-1.5 py-0.5 text-xs text-text-secondary">
                      {localize('com_ui_skill_current_version')}
                    </span>
                  )}
                </button>
                {canRestoreEntry && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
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

        {selectedVersion != null && (
          <div className="flex flex-col gap-2 border-t border-border-light pt-3">
            {snapshot.isLoading && <Spinner className="size-5" />}
            {snapshot.isError && (
              <p className="text-xs text-text-destructive">
                {localize('com_ui_skill_version_load_failed')}
              </p>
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
    <div className="flex items-center gap-2">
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
        <OGDialogContent className="max-w-md">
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
        <OGDialogContent className="max-w-md">
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_skill_history')}</OGDialogTitle>
          </OGDialogHeader>
          {renderVersionsBody()}
        </OGDialogContent>
      </OGDialog>
    </div>
  );
}
