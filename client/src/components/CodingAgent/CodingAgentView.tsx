/* eslint-disable i18next/no-literal-string */
import { useCallback, useEffect, useState } from 'react';
import type {
  CodingAgentStatus,
  CodingAgentToolResult,
  CodingCommandResult,
  CodingPullRequestResult,
  CodingWorkspaceEntry,
} from './types';
import type { CodingAgentClient } from './api';

export interface CodingAgentViewProps {
  client: CodingAgentClient;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Coding agent request failed';
}

export default function CodingAgentView({ client }: CodingAgentViewProps) {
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

  const reportResult = useCallback((result: CodingAgentToolResult): boolean => {
    if (!result.ok) {
      setError(result.error ?? `Coding agent tool failed (${result.code ?? 'failed'})`);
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
  }, [client, reportResult]);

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
            setError(result.error ?? 'Could not list workspace files');
          }
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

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
        setError(result.error ?? 'Pull request creation failed');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  let workspaceLabel = 'Loading…';
  if (status != null) {
    workspaceLabel = status.enabled ? (status.workspaceName ?? 'workspace') : 'Not configured';
  }
  let prStatusLabel = '';
  if (prResult != null) {
    if (!prResult.ok) {
      prStatusLabel = `${prResult.code ?? 'failed'}: ${prResult.error ?? 'Pull request failed'}`;
    } else if (prResult.url) {
      prStatusLabel = `PR #${prResult.number ?? ''}: ${prResult.url}`;
    } else {
      prStatusLabel = `PR created${prResult.number != null ? ` #${prResult.number}` : ''}`;
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 p-4" data-testid="coding-agent-view">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Coding Agent</h1>
          <p className="text-sm opacity-80" data-testid="coding-agent-status">
            Workspace: {workspaceLabel}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={approved}
            onChange={(event) => setApproved(event.target.checked)}
            aria-label="Approve mutating actions"
          />
          Approve mutating actions (write, run, commit, PR)
        </label>
      </header>

      {error != null && (
        <div role="alert" className="rounded border border-red-400 p-2 text-sm">
          {error}
        </div>
      )}

      {status != null && !status.enabled ? (
        <p data-testid="coding-agent-disabled">
          Coding workspace is not configured on this deployment.
        </p>
      ) : (
        <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          <section aria-label="Files" className="rounded border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-medium">Files</h2>
              <button type="button" onClick={refreshFiles} disabled={busy}>
                Refresh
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
              {entries.length === 0 && <li className="opacity-70">No files</li>}
            </ul>
          </section>

          <section aria-label="Editor" className="rounded border p-3 lg:col-span-2">
            <h2 className="mb-2 font-medium">Editor</h2>
            {selectedPath == null ? (
              <p className="text-sm opacity-70">Select a file to view or edit.</p>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span data-testid="selected-file">{selectedPath}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={saveFile} disabled={busy || editorLoading}>
                      Save
                    </button>
                    <button type="button" onClick={deleteFile} disabled={busy || editorLoading}>
                      Delete
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label="File editor"
                  className="min-h-48 w-full rounded border p-2 font-mono text-sm"
                  value={editorContent}
                  onChange={(event) => setEditorContent(event.target.value)}
                  disabled={editorLoading}
                />
              </div>
            )}
          </section>

          <section aria-label="Command output" className="rounded border p-3 lg:col-span-2">
            <h2 className="mb-2 font-medium">Command output</h2>
            <div className="mb-2 flex flex-wrap gap-2">
              <input
                aria-label="Command"
                className="min-w-48 flex-1 rounded border p-1 font-mono text-sm"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder="node -v"
              />
              <button type="button" onClick={runCommand} disabled={busy || command.trim() === ''}>
                Run command
              </button>
              <button type="button" onClick={runTests} disabled={busy}>
                Run tests
              </button>
            </div>
            {commandResult != null && (
              <pre
                data-testid="command-output"
                className="max-h-64 overflow-auto rounded bg-black/5 p-2 text-xs"
              >
                {commandResult.stdout ? `stdout:\n${commandResult.stdout}\n` : ''}
                {commandResult.stderr ? `stderr:\n${commandResult.stderr}\n` : ''}
                {commandResult.exitCode != null ? `[exit code: ${commandResult.exitCode}]` : ''}
                {commandResult.timedOut ? '[timed out]' : ''}
                {commandResult.truncated ? '[output truncated]' : ''}
              </pre>
            )}
          </section>

          <section aria-label="Diff" className="rounded border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-medium">Diff</h2>
              <button type="button" onClick={refreshDiff}>
                Refresh diff
              </button>
            </div>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={diffStaged}
                onChange={(event) => setDiffStaged(event.target.checked)}
                aria-label="Staged diff"
              />
              Staged
            </label>
            <pre
              data-testid="diff-output"
              className="max-h-64 overflow-auto rounded bg-black/5 p-2 text-xs"
            >
              {diff ?? ''}
            </pre>
          </section>

          <section aria-label="Pull request" className="rounded border p-3 lg:col-span-3">
            <h2 className="mb-2 font-medium">Pull request</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <input
                aria-label="Pull request title"
                className="rounded border p-1 text-sm"
                value={prTitle}
                onChange={(event) => setPrTitle(event.target.value)}
                placeholder="Title"
              />
              <input
                aria-label="Head branch"
                className="rounded border p-1 text-sm"
                value={prHead}
                onChange={(event) => setPrHead(event.target.value)}
                placeholder="feature/branch"
              />
              <input
                aria-label="Base branch"
                className="rounded border p-1 text-sm"
                value={prBase}
                onChange={(event) => setPrBase(event.target.value)}
                placeholder="main"
              />
            </div>
            <textarea
              aria-label="Pull request body"
              className="mt-2 w-full rounded border p-1 text-sm"
              value={prBody}
              onChange={(event) => setPrBody(event.target.value)}
              placeholder="Description"
            />
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={createPullRequest}
                disabled={busy || prTitle.trim() === '' || prHead.trim() === ''}
              >
                Create pull request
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
