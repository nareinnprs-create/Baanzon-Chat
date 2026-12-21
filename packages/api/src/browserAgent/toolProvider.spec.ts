import type { BrowserAgentService, BrowserRunRecord } from './types';
import type { BrowserAgentSettings } from './config';
import {
  BROWSER_AGENT_TOOL_NAMES,
  BROWSER_AGENT_TOOL_NAMES_LIST,
  createBrowserAgentTools,
  getBrowserAgentToolDefinitions,
} from './toolProvider';
import { BrowserRunStateError } from './errors';

const settings: BrowserAgentSettings = {
  enabled: true,
  allowedOrigins: ['https://example.com'],
  allowPrivateNetwork: false,
  maxSteps: 20,
  stepTimeoutMs: 15000,
  runTimeoutMs: 120000,
  maxOutputChars: 20000,
  screenshotDir: '/tmp/browser-agent',
  headless: true,
};

function makeRun(overrides: Partial<BrowserRunRecord> = {}): BrowserRunRecord {
  return {
    id: 'run-1',
    userId: 'user-1',
    goal: 'Navigate to https://example.com',
    status: 'pending_approval',
    steps: [
      {
        id: 'step-1',
        index: 0,
        title: 'Navigate to https://example.com',
        action: { type: 'navigate', url: 'https://example.com' },
        status: 'pending',
        logs: [],
      },
    ],
    approvals: [],
    ...overrides,
  };
}

function makeService(overrides: Partial<BrowserAgentService> = {}): BrowserAgentService {
  return {
    createRun: jest.fn(async () => makeRun()),
    getRun: jest.fn(async () => makeRun()),
    listRuns: jest.fn(async () => [makeRun()]),
    approveRun: jest.fn(async () => makeRun({ status: 'approved' })),
    rejectRun: jest.fn(async () => makeRun({ status: 'rejected' })),
    cancelRun: jest.fn(async () => makeRun({ status: 'cancelled' })),
    executeStep: jest.fn(async () =>
      makeRun({
        status: 'completed',
        steps: [
          {
            id: 'step-1',
            index: 0,
            title: 'Navigate to https://example.com',
            action: { type: 'navigate', url: 'https://example.com' },
            status: 'completed',
            logs: [],
            result: { url: 'https://example.com', title: 'Example' },
          },
        ],
      }),
    ),
    getScreenshot: jest.fn(async () => ({ buffer: Buffer.from('png'), contentType: 'image/png' })),
    getStatus: jest.fn(async () => ({
      enabled: true,
      allowedOrigins: ['https://example.com'],
      allowPrivateNetwork: false,
      maxSteps: 20,
      stepTimeoutMs: 15000,
      runTimeoutMs: 120000,
      maxOutputChars: 20000,
      engineAvailable: true,
    })),
    ...overrides,
  };
}

describe('browser agent tool provider', () => {
  it('exposes matching definitions and tool instances for every browser tool', () => {
    const definitions = getBrowserAgentToolDefinitions();
    const service = makeService();
    const tools = createBrowserAgentTools({ service, settings, userId: 'user-1' });
    expect(definitions.map((definition) => definition.name).sort()).toEqual(
      [...BROWSER_AGENT_TOOL_NAMES_LIST].sort(),
    );
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      [...BROWSER_AGENT_TOOL_NAMES_LIST].sort(),
    );
    for (const definition of definitions) {
      expect(definition.description).toBeTruthy();
      expect(definition.parameters).toBeDefined();
    }
  });

  it('creates a pending-approval plan from an action tool instead of executing it', async () => {
    const service = makeService();
    const tools = createBrowserAgentTools({ service, settings, userId: 'user-1' });
    const navigate = tools.find((tool) => tool.name === BROWSER_AGENT_TOOL_NAMES.navigate)!;
    const raw = await navigate.invoke({ url: 'https://example.com', goal: 'Open homepage' });
    const payload = JSON.parse(String(raw)) as {
      runId: string;
      status: string;
      requiresApproval: boolean;
    };
    expect(payload).toMatchObject({
      runId: 'run-1',
      status: 'pending_approval',
      requiresApproval: true,
    });
    expect(service.createRun).toHaveBeenCalledWith({
      userId: 'user-1',
      settings,
      goal: 'Open homepage',
      actions: [{ type: 'navigate', url: 'https://example.com' }],
    });
    expect(service.executeStep).not.toHaveBeenCalled();
  });

  it('returns structured error payloads from execute/get tools when the run is not approved', async () => {
    const service = makeService({
      executeStep: jest.fn(async () => {
        throw new BrowserRunStateError('Run must be approved before executing steps');
      }),
      getRun: jest.fn(async () => null),
    });
    const tools = createBrowserAgentTools({ service, settings, userId: 'user-1' });
    const execute = tools.find((tool) => tool.name === BROWSER_AGENT_TOOL_NAMES.executeStep)!;
    const executeResult = JSON.parse(
      String(await execute.invoke({ runId: 'run-1', stepId: 'step-1' })),
    ) as { error: string; code: string };
    expect(executeResult).toEqual({
      error: 'Run must be approved before executing steps',
      code: 'invalid_run_state',
    });
    const getRun = tools.find((tool) => tool.name === BROWSER_AGENT_TOOL_NAMES.getRun)!;
    const getResult = JSON.parse(String(await getRun.invoke({ runId: 'missing' }))) as {
      error: string;
      code: string;
    };
    expect(getResult.code).toBe('run_not_found');
  });
});
