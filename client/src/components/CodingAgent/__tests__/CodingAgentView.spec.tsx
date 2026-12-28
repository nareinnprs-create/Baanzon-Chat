import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CodingAgentStatus } from '../types';
import type { CodingAgentClient } from '../api';
import CodingAgentView from '../CodingAgentView';

const STATUS: CodingAgentStatus = {
  enabled: true,
  workspaceConfigured: true,
  workspaceName: 'demo-workspace',
  tools: [
    {
      name: 'coding_list_files',
      description: 'list',
      parameters: { type: 'object', properties: {} },
      requiresApproval: false,
    },
    {
      name: 'coding_write_file',
      description: 'write',
      parameters: { type: 'object', properties: {} },
      requiresApproval: true,
    },
  ],
  approvalRequiredTools: ['coding_write_file'],
};

function createFakeClient() {
  const files: Record<string, string> = {
    'src/app.ts': 'const answer = 41;\n',
  };
  const executeTool = jest.fn(
    async (tool: string, input: Record<string, unknown> = {}, approved = false) => {
      switch (tool) {
        case 'coding_list_files':
          return {
            ok: true,
            entries: [
              { path: 'src', type: 'dir' },
              { path: 'src/app.ts', type: 'file', size: 20 },
            ],
          };
        case 'coding_read_file':
          return { ok: true, path: input.path, content: files[String(input.path)] ?? '' };
        case 'coding_write_file':
          if (!approved) {
            return {
              ok: false,
              code: 'approval_required',
              error: 'Tool "coding_write_file" requires explicit approval before it can run',
            };
          }
          files[String(input.path)] = String(input.content);
          return { ok: true, path: input.path, bytesWritten: String(input.content).length };
        case 'coding_delete_file':
          if (!approved) {
            return { ok: false, code: 'approval_required', error: 'approval required' };
          }
          return { ok: true, deleted: true };
        case 'coding_run_command':
          if (!approved) {
            return { ok: false, code: 'approval_required', error: 'approval required' };
          }
          return {
            ok: true,
            stdout: 'v22.0.0\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            truncated: false,
          };
        case 'coding_run_tests':
          if (!approved) {
            return { ok: false, code: 'approval_required', error: 'approval required' };
          }
          return { ok: true, stdout: 'Tests: 3 passed\n', stderr: '', exitCode: 0 };
        case 'coding_git_diff':
          return { ok: true, diff: 'diff --git a/src/app.ts b/src/app.ts\n+const answer = 42;\n' };
        case 'coding_create_pr':
          if (!approved) {
            return { ok: false, code: 'approval_required', error: 'approval required' };
          }
          return {
            ok: false,
            code: 'not_configured',
            error: 'GITHUB_TOKEN is not configured for pull request creation',
          };
        default:
          return { ok: false, code: 'not_found', error: `Unknown tool ${tool}` };
      }
    },
  );
  const client: CodingAgentClient = {
    getStatus: jest.fn(async () => STATUS),
    executeTool,
    runTask: jest.fn(),
  };
  return { client, executeTool, files };
}

describe('CodingAgentView', () => {
  it('loads workspace files, opens a file and gates saving behind approval', async () => {
    const { client, executeTool, files } = createFakeClient();
    render(<CodingAgentView client={client} />);

    expect(await screen.findByTestId('coding-agent-status')).toHaveTextContent(
      'Workspace: demo-workspace',
    );
    const fileButton = await screen.findByRole('button', { name: 'src/app.ts' });
    fireEvent.click(fileButton);

    const editor = (await screen.findByLabelText('File editor')) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe('const answer = 41;\n'));

    fireEvent.change(editor, { target: { value: 'const answer = 42;\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('requires explicit approval');
    expect(executeTool).toHaveBeenCalledWith(
      'coding_write_file',
      { path: 'src/app.ts', content: 'const answer = 42;\n' },
      false,
    );

    fireEvent.click(screen.getByLabelText('Approve mutating actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(files['src/app.ts']).toBe('const answer = 42;\n'));
    expect(executeTool).toHaveBeenCalledWith(
      'coding_write_file',
      { path: 'src/app.ts', content: 'const answer = 42;\n' },
      true,
    );
  });

  it('runs commands and tests with bounded output display', async () => {
    const { client } = createFakeClient();
    render(<CodingAgentView client={client} />);
    await screen.findByRole('button', { name: 'src/app.ts' });

    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'node -v' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('approval required');
    expect(screen.queryByTestId('command-output')).toBeNull();

    fireEvent.click(screen.getByLabelText('Approve mutating actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    const output = await screen.findByTestId('command-output');
    expect(output).toHaveTextContent('stdout:');
    expect(output).toHaveTextContent('v22.0.0');
    expect(output).toHaveTextContent('[exit code: 0]');

    fireEvent.click(screen.getByRole('button', { name: 'Run tests' }));
    await waitFor(() =>
      expect(screen.getByTestId('command-output')).toHaveTextContent('Tests: 3 passed'),
    );
  });

  it('shows diffs and reports PR status including not_configured', async () => {
    const { client } = createFakeClient();
    render(<CodingAgentView client={client} />);
    await screen.findByRole('button', { name: 'src/app.ts' });

    fireEvent.click(screen.getByRole('button', { name: 'Refresh diff' }));
    await waitFor(() =>
      expect(screen.getByTestId('diff-output')).toHaveTextContent('+const answer = 42;'),
    );

    fireEvent.change(screen.getByLabelText('Pull request title'), {
      target: { value: 'Fix answer' },
    });
    fireEvent.change(screen.getByLabelText('Head branch'), { target: { value: 'feature/fix' } });
    fireEvent.click(screen.getByLabelText('Approve mutating actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));

    const prStatus = await screen.findByTestId('pr-status');
    expect(prStatus).toHaveTextContent('not_configured');
    expect(prStatus).toHaveTextContent('GITHUB_TOKEN is not configured');
  });

  it('shows a disabled message when no workspace is configured', async () => {
    const client: CodingAgentClient = {
      getStatus: jest.fn(async () => ({
        ...STATUS,
        enabled: false,
        workspaceConfigured: false,
        workspaceName: null,
      })),
      executeTool: jest.fn(),
      runTask: jest.fn(),
    };
    render(<CodingAgentView client={client} />);
    expect(await screen.findByTestId('coding-agent-disabled')).toHaveTextContent(
      'Coding workspace is not configured',
    );
    expect(screen.queryByRole('button', { name: 'src/app.ts' })).toBeNull();
  });
});
