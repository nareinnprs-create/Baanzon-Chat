import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { CheckCircle2, FlaskConical, History, XCircle } from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  OGDialogTrigger,
  Spinner,
} from '@librechat/client';
import { useLocalize } from '~/hooks';

/**
 * Skill tools: a static test (validation checks over the skill and its files)
 * and the version history with one-click restore for the owner.
 */
export default function SkillTools({
  skillId,
  canRestore,
}: {
  skillId: string;
  canRestore: boolean;
}) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const [testOpen, setTestOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);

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

  const restore = async (version: number) => {
    setRestoring(version);
    try {
      await dataService.restoreSkillVersion(skillId, version);
      await Promise.all([
        queryClient.invalidateQueries([QueryKeys.skill, skillId]),
        queryClient.invalidateQueries([QueryKeys.skills]),
        queryClient.invalidateQueries(['skill-versions', skillId]),
      ]);
    } catch {
      /** The dialog stays open so the list can be retried. */
    } finally {
      setRestoring(null);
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

  const renderVersionsBody = () => {
    if (versions.isLoading) {
      return <Spinner className="size-5" />;
    }
    const list = versions.data?.versions ?? [];
    if (list.length === 0) {
      return <p className="text-sm text-text-secondary">{localize('com_ui_skill_no_versions')}</p>;
    }
    return (
      <ul className="flex flex-col gap-2 text-sm">
        {list.map((entry) => {
          const title = entry.displayTitle || entry.name;
          const label = title ? `v${entry.version} · ${title}` : `v${entry.version}`;
          const canRestoreEntry = canRestore && entry.version !== versions.data?.currentVersion;
          return (
            <li key={entry.version} className="flex items-center justify-between gap-2">
              <span className="text-text-primary">{label}</span>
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
    );
  };

  return (
    <div className="flex items-center gap-2">
      <OGDialog open={testOpen} onOpenChange={setTestOpen}>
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
        </OGDialogContent>
      </OGDialog>

      <OGDialog open={historyOpen} onOpenChange={setHistoryOpen}>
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
