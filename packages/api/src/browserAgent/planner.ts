import { z } from 'zod';
import type {
  BrowserAction,
  BrowserActionType,
  BrowserRunPlanInput,
  BrowserRunStep,
} from './types';
import type { BrowserAgentSettings } from './config';
import { BrowserValidationError } from './errors';
import { BROWSER_ACTION_TYPES } from './types';

const formFieldSchema = z
  .object({
    selector: z.string().trim().min(1).max(500),
    value: z.string().max(10000),
  })
  .strict();

export const browserActionSchema = z
  .object({
    type: z.enum(BROWSER_ACTION_TYPES),
    url: z.string().trim().min(1).max(2048).optional(),
    selector: z.string().trim().min(1).max(500).optional(),
    text: z.string().max(10000).optional(),
    value: z.string().max(10000).optional(),
    option: z.string().max(1000).optional(),
    direction: z.enum(['up', 'down']).optional(),
    amount: z.number().int().positive().max(100000).optional(),
    ms: z.number().int().min(0).max(60000).optional(),
    tabId: z.string().trim().min(1).max(200).optional(),
    fields: z.array(formFieldSchema).min(1).max(50).optional(),
    submitSelector: z.string().trim().min(1).max(500).optional(),
    fullPage: z.boolean().optional(),
  })
  .strict();

export function parseBrowserAction(raw: unknown): BrowserAction {
  const parsed = browserActionSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? 'invalid action';
    throw new BrowserValidationError(`Invalid browser action: ${detail}`);
  }
  const action = parsed.data as BrowserAction;
  assertActionValid(action);
  return action;
}

export function assertActionValid(action: BrowserAction): void {
  const needsSelector: BrowserActionType[] = ['click', 'type', 'select'];
  if (needsSelector.includes(action.type) && !action.selector) {
    throw new BrowserValidationError(`${action.type} requires a selector`);
  }
  if (action.type === 'navigate' && !action.url) {
    throw new BrowserValidationError('navigate requires a url');
  }
  if (action.type === 'type' && action.text === undefined && action.value === undefined) {
    throw new BrowserValidationError('type requires text or value');
  }
  if (action.type === 'select' && action.option === undefined && action.value === undefined) {
    throw new BrowserValidationError('select requires option or value');
  }
  if (action.type === 'wait' && action.ms === undefined && !action.selector) {
    throw new BrowserValidationError('wait requires ms or selector');
  }
  if ((action.type === 'switchTab' || action.type === 'closeTab') && !action.tabId) {
    throw new BrowserValidationError(`${action.type} requires a tabId`);
  }
  if (action.type === 'fillForm') {
    if (!action.fields || action.fields.length === 0) {
      throw new BrowserValidationError('fillForm requires at least one field');
    }
    for (const field of action.fields) {
      if (!field.selector) {
        throw new BrowserValidationError('fillForm fields require a selector');
      }
    }
  }
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function extractUrlFromGoal(goal: string): string | undefined {
  const match = goal.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) {
    return undefined;
  }
  return match[0].replace(/[.,;:!?)\]]+$/, '');
}

export function describeAction(action: BrowserAction): string {
  switch (action.type) {
    case 'navigate':
      return `Navigate to ${action.url ?? ''}`;
    case 'click':
      return `Click ${action.selector ?? ''}`;
    case 'type':
      return `Type into ${action.selector ?? ''}`;
    case 'select':
      return `Select ${action.option ?? action.value ?? ''} in ${action.selector ?? ''}`;
    case 'scroll':
      return `Scroll ${action.direction ?? 'down'} ${action.amount ?? 500}px`;
    case 'wait':
      return action.selector ? `Wait for ${action.selector}` : `Wait ${action.ms ?? 1000}ms`;
    case 'extractText':
      return action.selector ? `Extract text from ${action.selector}` : 'Extract page text';
    case 'extractLinks':
      return action.selector ? `Extract links from ${action.selector}` : 'Extract page links';
    case 'extractTables':
      return action.selector ? `Extract tables from ${action.selector}` : 'Extract page tables';
    case 'screenshot':
      return action.fullPage ? 'Take full-page screenshot' : 'Take screenshot';
    case 'goBack':
      return 'Go back';
    case 'goForward':
      return 'Go forward';
    case 'openTab':
      return action.url ? `Open tab ${action.url}` : 'Open new tab';
    case 'switchTab':
      return `Switch to tab ${action.tabId ?? ''}`;
    case 'closeTab':
      return `Close tab ${action.tabId ?? ''}`;
    case 'listTabs':
      return 'List tabs';
    case 'fillForm':
      return `Fill form (${action.fields?.length ?? 0} field(s))`;
    default:
      return 'Browser action';
  }
}

function deriveActionsFromGoal(goal: string, startUrl?: string): BrowserAction[] {
  const url = startUrl ? normalizeUrl(startUrl) : extractUrlFromGoal(goal);
  if (!url) {
    throw new BrowserValidationError('A start URL or a URL in the goal is required');
  }
  const lower = goal.toLowerCase();
  const wantsTable = /\b(tables?|spreadsheets?)\b/.test(lower);
  const wantsLinks = /\b(links?|urls?|anchors?)\b/.test(lower);
  const wantsScreenshot = /\b(screenshot|snapshot|capture)\b/.test(lower);
  const wantsText =
    /\b(text|content|read|summari[sz]e|title|prices?|info(rmation)?|details?)\b/.test(lower);

  const actions: BrowserAction[] = [{ type: 'navigate', url }];
  if (wantsTable) {
    actions.push({ type: 'extractTables' });
  }
  if (wantsLinks) {
    actions.push({ type: 'extractLinks' });
  }
  if (wantsScreenshot) {
    actions.push({ type: 'screenshot', fullPage: true });
  }
  if (wantsText || (!wantsTable && !wantsLinks && !wantsScreenshot)) {
    actions.push({ type: 'extractText' });
  }
  return actions;
}

function buildSteps(actions: BrowserAction[]): BrowserRunStep[] {
  return actions.map((action, index) => ({
    id: `step-${index + 1}`,
    index,
    title: describeAction(action),
    action,
    status: 'pending',
    result: null,
    error: null,
    logs: [],
    startedAt: null,
    finishedAt: null,
    durationMs: null,
  }));
}

/**
 * Builds the reviewable action plan for a run. Explicit actions win (with a
 * leading navigate when a start URL is supplied); otherwise a deterministic
 * plan is derived from the goal text and its URL.
 */
export function createBrowserPlan(
  input: BrowserRunPlanInput,
  settings: BrowserAgentSettings,
): BrowserRunStep[] {
  const goal = typeof input.goal === 'string' ? input.goal.trim() : '';
  if (!goal) {
    throw new BrowserValidationError('goal is required as a non-empty string');
  }
  if (goal.length > 4000) {
    throw new BrowserValidationError('goal must be at most 4000 characters');
  }
  let actions: BrowserAction[];
  if (Array.isArray(input.actions) && input.actions.length > 0) {
    actions = input.actions.map(parseBrowserAction);
    if (input.startUrl && !actions.some((action) => action.type === 'navigate')) {
      actions = [{ type: 'navigate', url: normalizeUrl(input.startUrl) }, ...actions];
    }
  } else {
    actions = deriveActionsFromGoal(goal, input.startUrl);
  }
  if (actions.length > settings.maxSteps) {
    throw new BrowserValidationError(
      `Plan has ${actions.length} steps, exceeding the maximum of ${settings.maxSteps} steps`,
    );
  }
  return buildSteps(actions);
}
