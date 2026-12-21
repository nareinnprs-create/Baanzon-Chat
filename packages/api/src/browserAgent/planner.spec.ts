import type { BrowserAgentSettings } from './config';
import {
  assertActionValid,
  createBrowserPlan,
  extractUrlFromGoal,
  parseBrowserAction,
} from './planner';
import { BrowserValidationError } from './errors';

const settings: BrowserAgentSettings = {
  enabled: true,
  allowedOrigins: ['https://example.com'],
  allowPrivateNetwork: false,
  maxSteps: 3,
  stepTimeoutMs: 15000,
  runTimeoutMs: 120000,
  maxOutputChars: 20000,
  screenshotDir: '/tmp/browser-agent',
  headless: true,
};

describe('browser agent planner', () => {
  it('derives a navigate + extractText plan from a goal containing a URL', () => {
    const steps = createBrowserPlan({ goal: 'Read https://example.com/pricing page' }, settings);
    expect(steps.map((step) => step.action.type)).toEqual(['navigate', 'extractText']);
    expect(steps[0].action.url).toBe('https://example.com/pricing');
    expect(steps.map((step) => step.id)).toEqual(['step-1', 'step-2']);
    expect(steps.every((step) => step.status === 'pending')).toBe(true);
  });

  it('adds extraction steps for tables, links and screenshots mentioned in the goal', () => {
    const steps = createBrowserPlan(
      { goal: 'Extract the table, links and a screenshot', startUrl: 'example.com' },
      { ...settings, maxSteps: 10 },
    );
    expect(steps.map((step) => step.action.type)).toEqual([
      'navigate',
      'extractTables',
      'extractLinks',
      'screenshot',
    ]);
    expect(steps[0].action.url).toBe('https://example.com');
  });

  it('uses explicit actions, validating them and prepending navigate for startUrl', () => {
    const steps = createBrowserPlan(
      {
        goal: 'Search docs',
        startUrl: 'https://example.com/docs',
        actions: [
          { type: 'type', selector: '#q', text: 'hello' },
          { type: 'click', selector: '#search' },
        ],
      },
      { ...settings, maxSteps: 5 },
    );
    expect(steps.map((step) => step.action.type)).toEqual(['navigate', 'type', 'click']);
    expect(steps[1].title).toContain('#q');
  });

  it('rejects a missing URL, empty goal, invalid actions and plans over maxSteps', () => {
    expect(() => createBrowserPlan({ goal: 'Summarize the page' }, settings)).toThrow(
      BrowserValidationError,
    );
    expect(() => createBrowserPlan({ goal: '   ' }, settings)).toThrow(BrowserValidationError);
    expect(() =>
      createBrowserPlan({ goal: 'x', actions: [{ type: 'click' } as never] }, settings),
    ).toThrow(BrowserValidationError);
    expect(() =>
      createBrowserPlan(
        {
          goal: 'x',
          actions: [
            { type: 'navigate', url: 'https://example.com' },
            { type: 'extractText' },
            { type: 'extractLinks' },
            { type: 'screenshot' },
          ],
        },
        settings,
      ),
    ).toThrow(/maximum of 3 steps/);
  });

  it('extracts trailing punctuation off URLs and normalizes schemeless URLs', () => {
    expect(extractUrlFromGoal('See https://example.com/a?b=1, then stop.')).toBe(
      'https://example.com/a?b=1',
    );
    expect(extractUrlFromGoal('no url here')).toBeUndefined();
  });

  it('validates action semantics', () => {
    expect(() => assertActionValid({ type: 'navigate' })).toThrow(/requires a url/);
    expect(() => assertActionValid({ type: 'type', selector: '#x' })).toThrow(/requires text/);
    expect(() => assertActionValid({ type: 'select', selector: '#x' })).toThrow(/requires option/);
    expect(() => assertActionValid({ type: 'switchTab' })).toThrow(/requires a tabId/);
    expect(() => assertActionValid({ type: 'fillForm' })).toThrow(/at least one field/);
    expect(() => assertActionValid({ type: 'wait' })).toThrow(/requires ms or selector/);
    expect(parseBrowserAction({ type: 'wait', ms: 100 }).type).toBe('wait');
  });
});
