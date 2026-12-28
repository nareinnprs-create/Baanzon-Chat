import type { JsonSchemaType } from '@librechat/agents';
import type { CodingAgentToolDefinition, CodingAgentToolName } from './types';
import { CODING_AGENT_TOOL_NAMES, requiresCodingAgentApproval } from './types';

function objectSchema(
  properties: Record<string, unknown>,
  required?: string[],
): CodingAgentToolDefinition['parameters'] {
  return {
    type: 'object',
    properties,
    ...(required && required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

const PATH_PROPERTY = {
  type: 'string',
  description: 'Path relative to the workspace root. Absolute paths and ".." are rejected.',
};

const TOOL_DEFINITIONS: CodingAgentToolDefinition[] = [
  {
    name: CODING_AGENT_TOOL_NAMES.listFiles,
    description: 'List files under the coding workspace root, optionally scoped to a subdirectory.',
    parameters: objectSchema({
      path: PATH_PROPERTY,
      maxResults: { type: 'integer', minimum: 1, maximum: 500 },
    }),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.listFiles),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.readFile,
    description: 'Read a UTF-8 text file from the coding workspace.',
    parameters: objectSchema(
      {
        path: PATH_PROPERTY,
        startLine: { type: 'integer', minimum: 1 },
        maxLines: { type: 'integer', minimum: 1, maximum: 2000 },
      },
      ['path'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.readFile),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.writeFile,
    description:
      'Create or overwrite a UTF-8 text file inside the coding workspace (requires approval).',
    parameters: objectSchema(
      {
        path: PATH_PROPERTY,
        content: { type: 'string' },
        overwrite: { type: 'boolean' },
      },
      ['path', 'content'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.writeFile),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.deleteFile,
    description: 'Delete a single file inside the coding workspace (requires approval).',
    parameters: objectSchema({ path: PATH_PROPERTY }, ['path']),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.deleteFile),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.search,
    description:
      'Search text files in the coding workspace for a literal string or regular expression.',
    parameters: objectSchema(
      {
        query: { type: 'string' },
        path: PATH_PROPERTY,
        regex: { type: 'boolean' },
        maxResults: { type: 'integer', minimum: 1, maximum: 100 },
      },
      ['query'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.search),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.runCommand,
    description:
      'Run an allowlisted command inside the coding workspace without a shell (requires approval). Shell operators and blocklisted commands are rejected.',
    parameters: objectSchema(
      {
        command: { type: 'string' },
        cwd: PATH_PROPERTY,
        timeoutMs: { type: 'integer', minimum: 1, maximum: 300000 },
      },
      ['command'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.runCommand),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.gitStatus,
    description: 'Show git status for the coding workspace.',
    parameters: objectSchema({}),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.gitStatus),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.gitDiff,
    description:
      'Show git diff for the coding workspace, optionally scoped to a path or staged changes.',
    parameters: objectSchema({
      path: PATH_PROPERTY,
      staged: { type: 'boolean' },
    }),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.gitDiff),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.gitBranch,
    description:
      'List branches or create/switch to a new branch (requires approval; no force push).',
    parameters: objectSchema(
      {
        action: { type: 'string', enum: ['list', 'current', 'create'] },
        name: { type: 'string' },
      },
      ['action'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.gitBranch),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.gitCommit,
    description: 'Stage the given files and create a git commit (requires approval).',
    parameters: objectSchema(
      {
        message: { type: 'string' },
        files: { type: 'array', items: { type: 'string' } },
      },
      ['message', 'files'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.gitCommit),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.createPullRequest,
    description:
      'Open a GitHub pull request using the deployment GITHUB_TOKEN (requires approval).',
    parameters: objectSchema(
      {
        title: { type: 'string' },
        head: { type: 'string' },
        base: { type: 'string' },
        body: { type: 'string' },
        repo: { type: 'string', description: 'Optional "owner/repo"; defaults to origin remote.' },
        draft: { type: 'boolean' },
      },
      ['title', 'head', 'base'],
    ),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.createPullRequest),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.detectTests,
    description: 'Detect package manager and test/lint scripts from package.json.',
    parameters: objectSchema({}),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.detectTests),
  },
  {
    name: CODING_AGENT_TOOL_NAMES.runTests,
    description: 'Run a detected package.json test script with bounded output (requires approval).',
    parameters: objectSchema({
      script: { type: 'string', description: 'Script name from package.json (defaults to test).' },
      timeoutMs: { type: 'integer', minimum: 1, maximum: 300000 },
    }),
    requiresApproval: requiresCodingAgentApproval(CODING_AGENT_TOOL_NAMES.runTests),
  },
];

const BY_NAME = new Map<string, CodingAgentToolDefinition>(
  TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
);

export function getCodingAgentToolDefinitions(): CodingAgentToolDefinition[] {
  return TOOL_DEFINITIONS.map((definition) => ({ ...definition }));
}

export function getCodingAgentToolDefinition(name: string): CodingAgentToolDefinition | undefined {
  return BY_NAME.get(name);
}

/** Registry-shaped definitions for `loadToolDefinitions` / tool classification. */
export function getCodingAgentRegistryDefinitions(): Array<{
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}> {
  return TOOL_DEFINITIONS.map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters as unknown as Record<string, unknown>,
  }));
}

export function getCodingAgentLangChainToolDefinitions(): Array<{
  name: CodingAgentToolName;
  description: string;
  parameters: JsonSchemaType;
}> {
  return TOOL_DEFINITIONS.map((definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters as unknown as JsonSchemaType,
  }));
}
