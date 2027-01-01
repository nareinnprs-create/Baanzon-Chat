import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CodingAgentStatus,
  CodingAgentToolResult,
  CodingCommandResult,
  CodingPullRequestResult,
  CodingWorkspaceEntry,
} from './types';
import type { CodingAgentClient } from './api';
import { CODING_AGENT_LABELS as L, useCodingAgentLocalize } from './labels';

export interface CodingAgentViewProps {
  client: CodingAgentClient;
}

export default function CodingAgentView({ client }: CodingAgentViewProps) {
  const localize = useCodingAgentLocalize();
  const localizeRef = useRef(localize);
  localizeRef.current = localize;
  const [status, setStatus] = useState<CodingAgentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<CodingWorkspaceEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorLoading, setEditorLoading] = useState(false);
  const [approved, setApproved] = useState(false);
  const [command, setCommand] = useState('');
  const [commandResult, setCommandResult] = useState<CodingCommandResult | null>(null);
  const [diff, setDiff] = useState<string | null>(null);
  const [diffStaged, setDiffStaged] = useState(false);
  const [prTitle, setPrTitle] = useState('');
  const [prHead, setPrHead] = useState('');
  const [prBase, setPrBase] = useState('main');
  const [prBody, setPrBody] = useState('');
  const [prResult, setPrResult] = useState<CodingPullRequestResult | null>(null);
  const [busy, setBusy] = useState(false);

  const errorMessage = useCallback(
    (caught: unknown) =>
      caught instanceof Error ? caught.message : localizeRef.current(L.requestFailed),
    [],
  );

  const reportResult = useCallback((result: CodingAgentToolResult): boolean => {
    if (!result.ok) {
      setError(result.error ?? localizeRef.current(L.toolFailed, { 0: result.code ?? 'failed' }));
      return false;
    }
    return true;
  }, []);

  const refreshFiles = useCallback(async () => {
    try {
      const result = await client.executeTool('coding_list_files', {});
      if (!reportResult(result)) return;
      const list = Array.isArray(result.entries) ? (result.entries as CodingWorkspaceEntry[]) : [];
      setEntries(list);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [client, errorMessage, reportResult]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = await client.getStatus();
        if (cancelled) return;
        setStatus(next);
        if (next.enabled) {
          const result = await client.executeTool('coding_list_files', {});
          if (cancelled) return;
          if (result.ok) {
            const list = Array.isArray(result.entries)
              ? (result.entries as CodingWorkspaceEntry[])
              : [];
            setEntries(list);
          } else {
            setError(result.error ?? localizeRef.current(L.listFilesFailed));
          }
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, errorMessage]);

  const loadFile = async (path: string) => {
    setError(null);
    setEditorLoading(true);
    try {
      const result = await client.executeTool('coding_read_file', { path });
      if (!reportResult(result)) return;
      setSelectedPath(path);
      setEditorContent(typeof result.content === 'string' ? result.content : '');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setEditorLoading(false);
    }
  };

  const saveFile = async () => {
    if (selectedPath == null) return;
    setError(null);
    setBusy(true);
    try {
      const result = await client.executeTool(
        'coding_write_file',
        { path: selectedPath, content: editorContent },
        approved,
      );
      if (reportResult(result)) await refreshFiles();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteFile = async () => {
    if (selectedPath == null) return;
    setError(null);
    setBusy(true);
    try {
      const result = await client.executeTool(
        'coding_delete_file',
        { path: selectedPath },
        approved,
      );
      if (reportResult(result)) {
        setSelectedPath(null);
        setEditorContent('');
        await refreshFiles();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runCommand = async () => {
    setError(null);
    setBusy(true);
    setCommandResult(null);
    try {
      const result = await client.executeTool('coding_run_command', { command }, approved);
      if (!reportResult(result)) return;
      setCommandResult(result as CodingCommandResult);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runTests = async () => {
    setError(null);
    setBusy(true);
    setCommandResult(null);
    try {
      const result = await client.executeTool('coding_run_tests', {}, approved);
      if (!reportResult(result)) return;
      setCommandResult(result as CodingCommandResult);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const refreshDiff = async () => {
    setError(null);
    try {
      const result = await client.executeTool('coding_git_diff', { staged: diffStaged });
      if (!reportResult(result)) return;
      setDiff(typeof result.diff === 'string' ? result.diff : '');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const createPullRequest = async () => {
    setError(null);
    setPrResult(null);
    setBusy(true);
    try {
      const result = await client.executeTool(
        'coding_create_pr',
        { title: prTitle, head: prHead, base: prBase, body: prBody },
        approved,
      );
      setPrResult(result as CodingPullRequestResult);
      if (!result.ok) {
        setError(result.error ?? localize(L.prCreateFailed));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  let workspaceLabel = localize(L.loading);
  if (status != null) {
    workspaceLabel = status.enabled
      ? (status.workspaceName ?? localize(L.workspaceFallback))
      : localize(L.notConfigured);
  }
  let prStatusLabel = '';
  if (prResult != null) {
    if (!prResult.ok) {
      prStatusLabel = localize(L.prFailed, {
        0: prResult.code ?? 'failed',
        1: prResult.error ?? localize(L.prCreateFailed),
      });
    } else if (prResult.url) {
      prStatusLabel = localize(L.prUrl, { 0: prResult.number ?? '', 1: prResult.url });
    } else if (prResult.number != null) {
      prStatusLabel = localize(L.prCreatedNumber, { 0: prResult.number });
    } else {
      prStatusLabel = localize(L.prCreated);
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 p-4" data-testid="coding-agent-view">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{localize(L.title)}</h1>
          <p className="text-sm opacity-80" data-testid="coding-agent-status">
            {localize(L.workspaceStatus, { 0: workspaceLabel })}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={approved}
            onChange={(event) => setApproved(event.target.checked)}
            aria-label={localize(L.approveLabel)}
          />
          {localize(L.approveToggle)}
        </label>
      </header>

      {error != null && (
        <div role="alert" className="rounded border border-red-400 p-2 text-sm">
          {error}
        </div>
      )}

      {status != null && !status.enabled ? (
        <p data-testid="coding-agent-disabled">{localize(L.disabled)}</p>
      ) : (
        <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          <section aria-label={localize(L.files)} className="rounded border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-medium">{localize(L.files)}</h2>
              <button type="button" onClick={refreshFiles} disabled={busy}>
                {localize(L.refresh)}
              </button>
            </div>
            <ul className="max-h-80 overflow-auto text-sm">
              {entries.map((entry) =>
                entry.type === 'dir' ? (
                  <li key={entry.path} className="opacity-70">
                    {entry.path}/
                  </li>
                ) : (
                  <li key={entry.path}>
                    <button
                      type="button"
                      onClick={() => loadFile(entry.path)}
                      aria-current={selectedPath === entry.path ? 'true' : undefined}
                      className="text-left underline-offset-2 hover:underline"
                    >
                      {entry.path}
                    </button>
                  </li>
                ),
              )}
              {entries.length === 0 && <li className="opacity-70">{localize(L.noFiles)}</li>}
            </ul>
          </section>

          <section aria-label={localize(L.editor)} className="rounded border p-3 lg:col-span-2">
            <h2 className="mb-2 font-medium">{localize(L.editor)}</h2>
            {selectedPath == null ? (
              <p className="text-sm opacity-70">{localize(L.editorEmpty)}</p>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span data-testid="selected-file">{selectedPath}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={saveFile} disabled={busy || editorLoading}>
                      {localize(L.save)}
                    </button>
                    <button type="button" onClick={deleteFile} disabled={busy || editorLoading}>
                      {localize(L.delete)}
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label={localize(L.editorLabel)}
                  className="min-h-48 w-full rounded border p-2 font-mono text-sm"
                  value={editorContent}
                  onChange={(event) => setEditorContent(event.target.value)}
                  disabled={editorLoading}
                />
              </div>
            )}
          </section>

          <section
            aria-label={localize(L.commandOutput)}
            className="rounded border p-3 lg:col-span-2"
          >
            <h2 className="mb-2 font-medium">{localize(L.commandOutput)}</h2>
            <div className="mb-2 flex flex-wrap gap-2">
              <input
                aria-label={localize(L.command)}
                className="min-w-48 flex-1 rounded border p-1 font-mono text-sm"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder={localize(L.commandPlaceholder)}
              />
              <button type="button" onClick={runCommand} disabled={busy || command.trim() === ''}>
                {localize(L.runCommand)}
              </button>
              <button type="button" onClick={runTests} disabled={busy}>
                {localize(L.runTests)}
              </button>
            </div>
            {commandResult != null && (
              <pre
                data-testid="command-output"
                className="max-h-64 overflow-auto rounded bg-black/5 p-2 text-xs"
              >
                {commandResult.stdout ? `${localize(L.stdout)}\n${commandResult.stdout}\n` : ''}
                {commandResult.stderr ? `${localize(L.stderr)}\n${commandResult.stderr}\n` : ''}
                {commandResult.exitCode != null
                  ? localize(L.exitCode, { 0: commandResult.exitCode })
                  : ''}
                {commandResult.timedOut ? localize(L.timedOut) : ''}
                {commandResult.truncated ? localize(L.truncated) : ''}
              </pre>
            )}
          </section>

          <section aria-label={localize(L.diff)} className="rounded border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-medium">{localize(L.diff)}</h2>
              <button type="button" onClick={refreshDiff}>
                {localize(L.refreshDiff)}
              </button>
            </div>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={diffStaged}
                onChange={(event) => setDiffStaged(event.target.checked)}
                aria-label={localize(L.stagedDiff)}
              />
              {localize(L.staged)}
            </label>
            <pre
              data-testid="diff-output"
              className="max-h-64 overflow-auto rounded bg-black/5 p-2 text-xs"
            >
              {diff ?? ''}
            </pre>
          </section>

          <section
            aria-label={localize(L.pullRequest)}
            className="rounded border p-3 lg:col-span-3"
          >
            <h2 className="mb-2 font-medium">{localize(L.pullRequest)}</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <input
                aria-label={localize(L.prTitle)}
                className="rounded border p-1 text-sm"
                value={prTitle}
                onChange={(event) => setPrTitle(event.target.value)}
                placeholder={localize(L.prTitlePlaceholder)}
              />
              <input
                aria-label={localize(L.headBranch)}
                className="rounded border p-1 text-sm"
                value={prHead}
                onChange={(event) => setPrHead(event.target.value)}
                placeholder={localize(L.headBranchPlaceholder)}
              />
              <input
                aria-label={localize(L.baseBranch)}
                className="rounded border p-1 text-sm"
                value={prBase}
                onChange={(event) => setPrBase(event.target.value)}
                placeholder={localize(L.baseBranchPlaceholder)}
              />
            </div>
            <textarea
              aria-label={localize(L.prBody)}
              className="mt-2 w-full rounded border p-1 text-sm"
              value={prBody}
              onChange={(event) => setPrBody(event.target.value)}
              placeholder={localize(L.prBodyPlaceholder)}
            />
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={createPullRequest}
                disabled={busy || prTitle.trim() === '' || prHead.trim() === ''}
              >
                {localize(L.createPr)}
              </button>
              {prResult != null && (
                <span data-testid="pr-status" className="text-sm">
                  {prStatusLabel}
                </span>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
