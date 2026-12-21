import { z } from 'zod';
import { tool } from '@librechat/agents/langchain/tools';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { LCTool } from '@librechat/agents';
import type { BrowserAction, BrowserAgentService } from './types';
import type { BrowserAgentSettings } from './config';
import { BrowserAgentError } from './errors';

export const BROWSER_AGENT_TOOL_NAMES = {
  navigate: 'browser_navigate',
  click: 'browser_click',
  type: 'browser_type',
  select: 'browser_select',
  extractText: 'browser_extract_text',
  extractLinks: 'browser_extract_links',
  extractTables: 'browser_extract_tables',
  screenshot: 'browser_screenshot',
  fillForm: 'browser_fill_form',
  executeStep: 'browser_execute_step',
  getRun: 'browser_get_run',
} as const;

export type BrowserAgentToolName =
  (typeof BROWSER_AGENT_TOOL_NAMES)[keyof typeof BROWSER_AGENT_TOOL_NAMES];

export const BROWSER_AGENT_TOOL_NAMES_LIST: BrowserAgentToolName[] =
  Object.values(BROWSER_AGENT_TOOL_NAMES);

export interface BrowserToolProviderDeps {
  service: BrowserAgentService;
  settings: BrowserAgentSettings;
  userId: string;
}

const APPROVAL_MESSAGE =
  'Browser plan created and awaiting user approval in the Browser Agent workspace. After approval, call browser_execute_step for each pending step.';

function summarizeRun(run: Awaited<ReturnType<BrowserAgentService['createRun']>>) {
  return {
    runId: run.id,
    status: run.status,
    goal: run.goal,
    requiresApproval: run.status === 'pending_approval',
    steps: run.steps.map((step) => ({
      id: step.id,
      title: step.title,
      status: step.status,
    })),
    results: run.results ?? null,
    error: run.error ?? null,
  };
}

function errorPayload(error: unknown): string {
  if (error instanceof BrowserAgentError) {
    return JSON.stringify({ error: error.message, code: error.code });
  }
  throw error;
}

async function planAction(
  deps: BrowserToolProviderDeps,
  goal: string,
  action: BrowserAction,
): Promise<string> {
  try {
    const run = await deps.service.createRun({
      userId: deps.userId,
      settings: deps.settings,
      goal,
      actions: [action],
    });
    return JSON.stringify({ ...summarizeRun(run), message: APPROVAL_MESSAGE });
  } catch (error) {
    return errorPayload(error);
  }
}

export function getBrowserAgentToolDefinitions(): LCTool[] {
  return [
    {
      name: BROWSER_AGENT_TOOL_NAMES.navigate,
      description:
        'Plan navigation to an allowlisted URL. Creates a browser run pending user approval; no page is opened until the user approves it.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Absolute http(s) URL to navigate to.' },
          goal: { type: 'string', description: 'Short description of why this page is needed.' },
        },
        required: ['url'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.click,
      description:
        'Plan a click on an element identified by CSS selector. Creates a browser run pending user approval.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector of the element to click.' },
          goal: { type: 'string', description: 'Short description of the click.' },
        },
        required: ['selector'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.type,
      description:
        'Plan typing text into an input identified by CSS selector. Creates a browser run pending user approval.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector of the input.' },
          text: { type: 'string', description: 'Text to type into the input.' },
          goal: { type: 'string', description: 'Short description of the action.' },
        },
        required: ['selector', 'text'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.select,
      description:
        'Plan selecting an option in a dropdown identified by CSS selector. Creates a browser run pending user approval.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector of the select element.' },
          option: { type: 'string', description: 'Option value to select.' },
          goal: { type: 'string', description: 'Short description of the action.' },
        },
        required: ['selector', 'option'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.extractText,
      description: 'Plan extracting visible text from the page or a CSS selector.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'Optional CSS selector to scope extraction.' },
          goal: { type: 'string', description: 'Short description of the extraction.' },
        },
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.extractLinks,
      description: 'Plan extracting links (text + href) from the page or a CSS selector.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'Optional CSS selector to scope extraction.' },
          goal: { type: 'string', description: 'Short description of the extraction.' },
        },
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.extractTables,
      description: 'Plan extracting HTML tables as headers and rows.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'Optional CSS selector to scope extraction.' },
          goal: { type: 'string', description: 'Short description of the extraction.' },
        },
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.screenshot,
      description: 'Plan capturing a PNG screenshot of the page.',
      parameters: {
        type: 'object',
        properties: {
          fullPage: { type: 'boolean', description: 'Capture the full scrollable page.' },
          goal: { type: 'string', description: 'Short description of the screenshot.' },
        },
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.fillForm,
      description: 'Plan filling multiple form fields and optionally submitting the form.',
      parameters: {
        type: 'object',
        properties: {
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                selector: { type: 'string' },
                value: { type: 'string' },
              },
              required: ['selector', 'value'],
            },
          },
          submitSelector: { type: 'string', description: 'Optional submit button selector.' },
          goal: { type: 'string', description: 'Short description of the form fill.' },
        },
        required: ['fields'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.executeStep,
      description:
        'Execute one approved browser run step. Fails with a clear error while the run is still pending approval.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'Browser run id.' },
          stepId: { type: 'string', description: 'Step id to execute.' },
        },
        required: ['runId', 'stepId'],
      },
    },
    {
      name: BROWSER_AGENT_TOOL_NAMES.getRun,
      description: 'Read a browser run status, steps, results and audit error.',
      parameters: {
        type: 'object',
        properties: {
          runId: { type: 'string', description: 'Browser run id.' },
        },
        required: ['runId'],
      },
    },
  ] as LCTool[];
}

/**
 * Builds the agent-facing browser toolset for one authenticated user. Every
 * action tool goes through the approval gate: it only creates a pending run
 * plan and returns the run id; execution is a separate explicit tool call that
 * the service refuses until the user approves the run.
 */
export function createBrowserAgentTools(deps: BrowserToolProviderDeps): DynamicStructuredTool[] {
  return [
    tool(
      async ({ url, goal }) =>
        planAction(deps, goal ?? `Navigate to ${url}`, { type: 'navigate', url }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.navigate,
        description:
          'Plan navigation to an allowlisted URL. Creates a browser run pending user approval.',
        schema: z.object({
          url: z.string().min(1).describe('Absolute http(s) URL to navigate to.'),
          goal: z.string().optional().describe('Short description of why this page is needed.'),
        }),
      },
    ),
    tool(
      async ({ selector, goal }) =>
        planAction(deps, goal ?? `Click ${selector}`, { type: 'click', selector }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.click,
        description: 'Plan a click on an element in the active browser session.',
        schema: z.object({
          selector: z.string().min(1).describe('CSS selector of the element to click.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ selector, text, goal }) =>
        planAction(deps, goal ?? `Type into ${selector}`, { type: 'type', selector, text }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.type,
        description: 'Plan typing text into an input identified by CSS selector.',
        schema: z.object({
          selector: z.string().min(1).describe('CSS selector of the input.'),
          text: z.string().describe('Text to type into the input.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ selector, option, goal }) =>
        planAction(deps, goal ?? `Select ${option} in ${selector}`, {
          type: 'select',
          selector,
          option,
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.select,
        description: 'Plan selecting an option in a dropdown identified by CSS selector.',
        schema: z.object({
          selector: z.string().min(1).describe('CSS selector of the select element.'),
          option: z.string().min(1).describe('Option value to select.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ selector, goal }) =>
        planAction(deps, goal ?? 'Extract page text', {
          type: 'extractText',
          ...(selector ? { selector } : {}),
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.extractText,
        description: 'Plan extracting visible text from the page or a CSS selector.',
        schema: z.object({
          selector: z.string().optional().describe('Optional CSS selector to scope extraction.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ selector, goal }) =>
        planAction(deps, goal ?? 'Extract page links', {
          type: 'extractLinks',
          ...(selector ? { selector } : {}),
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.extractLinks,
        description: 'Plan extracting links (text + href) from the page or a CSS selector.',
        schema: z.object({
          selector: z.string().optional().describe('Optional CSS selector to scope extraction.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ selector, goal }) =>
        planAction(deps, goal ?? 'Extract page tables', {
          type: 'extractTables',
          ...(selector ? { selector } : {}),
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.extractTables,
        description: 'Plan extracting HTML tables as headers and rows.',
        schema: z.object({
          selector: z.string().optional().describe('Optional CSS selector to scope extraction.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ fullPage, goal }) =>
        planAction(deps, goal ?? 'Take screenshot', {
          type: 'screenshot',
          ...(fullPage !== undefined ? { fullPage } : {}),
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.screenshot,
        description: 'Plan capturing a PNG screenshot of the page.',
        schema: z.object({
          fullPage: z.boolean().optional().describe('Capture the full scrollable page.'),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ fields, submitSelector, goal }) =>
        planAction(deps, goal ?? 'Fill form', {
          type: 'fillForm',
          fields,
          ...(submitSelector ? { submitSelector } : {}),
        }),
      {
        name: BROWSER_AGENT_TOOL_NAMES.fillForm,
        description: 'Plan filling multiple form fields and optionally submitting the form.',
        schema: z.object({
          fields: z.array(
            z.object({
              selector: z.string().min(1),
              value: z.string(),
            }),
          ),
          submitSelector: z.string().optional(),
          goal: z.string().optional(),
        }),
      },
    ),
    tool(
      async ({ runId, stepId }) => {
        try {
          const run = await deps.service.executeStep({
            userId: deps.userId,
            runId,
            stepId,
            settings: deps.settings,
          });
          const step = run.steps.find((entry) => entry.id === stepId) ?? null;
          return JSON.stringify({ ...summarizeRun(run), step });
        } catch (error) {
          return errorPayload(error);
        }
      },
      {
        name: BROWSER_AGENT_TOOL_NAMES.executeStep,
        description: 'Execute one approved browser run step.',
        schema: z.object({
          runId: z.string().min(1).describe('Browser run id.'),
          stepId: z.string().min(1).describe('Step id to execute.'),
        }),
      },
    ),
    tool(
      async ({ runId }) => {
        try {
          const run = await deps.service.getRun(deps.userId, runId);
          if (!run) {
            return JSON.stringify({ error: 'Browser run not found', code: 'run_not_found' });
          }
          return JSON.stringify(summarizeRun(run));
        } catch (error) {
          return errorPayload(error);
        }
      },
      {
        name: BROWSER_AGENT_TOOL_NAMES.getRun,
        description: 'Read a browser run status, steps, results and audit error.',
        schema: z.object({
          runId: z.string().min(1).describe('Browser run id.'),
        }),
      },
    ),
  ];
}
