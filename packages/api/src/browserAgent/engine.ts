import fs from 'node:fs';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type {
  BrowserAction,
  BrowserEngine,
  BrowserEngineExecuteOptions,
  BrowserEngineExecutionResult,
  BrowserEngineLaunchOptions,
  BrowserEngineSession,
  BrowserLink,
  BrowserTable,
  BrowserTabInfo,
} from './types';
import {
  BrowserAbortError,
  BrowserTimeoutError,
  BrowserUnavailableError,
  BrowserValidationError,
} from './errors';

interface PlaywrightLike {
  chromium: {
    launch(options?: { headless?: boolean }): Promise<Browser>;
    executablePath(): string;
  };
}

export interface PlaywrightEngineOptions {
  /** Test seam: returns the loaded playwright module. */
  loadModule?: () => PlaywrightLike;
  /** Overrides `settings.headless`. */
  headless?: boolean;
}

const INSTALL_HINT =
  'Browser binary unavailable. Install Chromium on the server with "npx playwright install chromium".';

function defaultLoadModule(): PlaywrightLike {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load keeps API bootable without Playwright installed
    return require('playwright') as PlaywrightLike;
  } catch {
    throw new BrowserUnavailableError(
      'Browser engine unavailable: the "playwright" package is not installed on the server. Install it and run "npx playwright install chromium".',
    );
  }
}

function isMissingBrowserError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return (
    lower.includes("executable doesn't exist") ||
    lower.includes('executable does not exist') ||
    lower.includes('browser executable') ||
    lower.includes('browsertype.launch') ||
    lower.includes('please run the following command')
  );
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new BrowserAbortError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new BrowserAbortError());
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function mapPlaywrightError(error: unknown): Error {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'BrowserAbortError') {
      return new BrowserAbortError();
    }
    if (error.name === 'TimeoutError' || /timeout \d+ms exceeded/i.test(error.message)) {
      return new BrowserTimeoutError(`Browser action timed out: ${error.message}`);
    }
    return error;
  }
  return new Error(String(error));
}

async function pageState(page: Page): Promise<{ url: string; title: string }> {
  const url = page.url();
  let title = '';
  try {
    title = await page.title();
  } catch {
    title = '';
  }
  return { url, title };
}

function createPlaywrightSession(browser: Browser, context: BrowserContext): BrowserEngineSession {
  const tabs = new Map<Page, string>();
  let nextTabNumber = 0;
  let activePage: Page | null = null;
  let closed = false;

  const registerPage = (page: Page): string => {
    const existing = tabs.get(page);
    if (existing) {
      return existing;
    }
    nextTabNumber += 1;
    const id = `tab-${nextTabNumber}`;
    tabs.set(page, id);
    return id;
  };

  const ensureActivePage = async (): Promise<Page> => {
    if (activePage && !activePage.isClosed()) {
      return activePage;
    }
    const openPages = context.pages().filter((page) => !page.isClosed());
    if (openPages.length > 0) {
      activePage = openPages[openPages.length - 1];
      registerPage(activePage);
      return activePage;
    }
    const created = await context.newPage();
    registerPage(created);
    activePage = created;
    return created;
  };

  const listTabs = async (): Promise<BrowserTabInfo[]> => {
    const current = await ensureActivePage();
    const infos: BrowserTabInfo[] = [];
    for (const page of context.pages()) {
      if (page.isClosed()) {
        continue;
      }
      const id = registerPage(page);
      const state = await pageState(page);
      infos.push({ id, url: state.url, title: state.title, active: page === current });
    }
    return infos;
  };

  const initialState = async (): Promise<BrowserEngineExecutionResult> => {
    const page = await ensureActivePage();
    const state = await pageState(page);
    return { url: state.url, title: state.title };
  };

  context.on('page', (page) => {
    if (!tabs.has(page)) {
      registerPage(page);
    }
  });

  const initialPage = context.pages()[0];
  if (initialPage) {
    registerPage(initialPage);
    activePage = initialPage;
  }

  async function execute(
    action: BrowserAction,
    executeOptions: BrowserEngineExecuteOptions,
  ): Promise<BrowserEngineExecutionResult> {
    if (closed) {
      throw new BrowserValidationError('Browser session is closed');
    }
    const { signal, timeoutMs } = executeOptions;
    if (signal.aborted) {
      throw new BrowserAbortError();
    }
    try {
      const page = await ensureActivePage();
      switch (action.type) {
        case 'navigate': {
          if (!action.url) {
            throw new BrowserValidationError('navigate requires a url');
          }
          await page.goto(action.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          return await initialState();
        }
        case 'click': {
          if (!action.selector) {
            throw new BrowserValidationError('click requires a selector');
          }
          await page.locator(action.selector).first().click({ timeout: timeoutMs });
          await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
          return await initialState();
        }
        case 'type': {
          if (!action.selector) {
            throw new BrowserValidationError('type requires a selector');
          }
          const value = action.text ?? action.value ?? '';
          await page.locator(action.selector).first().fill(value, { timeout: timeoutMs });
          return await initialState();
        }
        case 'select': {
          if (!action.selector) {
            throw new BrowserValidationError('select requires a selector');
          }
          const option = action.option ?? action.value ?? '';
          await page.locator(action.selector).first().selectOption(option, { timeout: timeoutMs });
          return await initialState();
        }
        case 'scroll': {
          const amount = action.amount ?? 500;
          const delta = action.direction === 'up' ? -amount : amount;
          await page.mouse.wheel(0, delta);
          return await initialState();
        }
        case 'wait': {
          if (action.selector) {
            await page
              .locator(action.selector)
              .first()
              .waitFor({ state: 'visible', timeout: action.ms ?? timeoutMs });
          } else {
            await sleep(Math.min(action.ms ?? 1000, timeoutMs), signal);
          }
          return await initialState();
        }
        case 'extractText': {
          const locator = action.selector
            ? page.locator(action.selector).first()
            : page.locator('body');
          const text = await locator.innerText({ timeout: timeoutMs });
          return { ...(await initialState()), text };
        }
        case 'extractLinks': {
          const scope = action.selector ?? 'a[href]';
          const selector = action.selector ? `${action.selector} a[href]` : scope;
          const links = await page.evaluate((linkSelector) => {
            const anchors = Array.from(document.querySelectorAll(linkSelector));
            return anchors.slice(0, 500).map((anchor) => ({
              text: (anchor.textContent ?? '').trim().slice(0, 500),
              href: (anchor as HTMLAnchorElement).href,
            }));
          }, selector);
          return { ...(await initialState()), links: links as BrowserLink[] };
        }
        case 'extractTables': {
          const tableSelector = action.selector ? `${action.selector} table` : 'table';
          const tables = await page.evaluate((selector) => {
            const elements = Array.from(document.querySelectorAll(selector)).slice(0, 50);
            return elements.map((table) => {
              const rowElements = Array.from((table as HTMLTableElement).rows).slice(0, 500);
              const cellText = (cell: HTMLTableCellElement) =>
                (cell.textContent ?? '').trim().slice(0, 1000);
              if (rowElements.length === 0) {
                return { headers: [], rows: [] };
              }
              const firstCells = Array.from(rowElements[0].cells);
              const hasHeaderCells =
                firstCells.length > 0 && firstCells.every((cell) => cell.tagName === 'TH');
              const headers = hasHeaderCells ? firstCells.map(cellText) : [];
              const dataRows = hasHeaderCells ? rowElements.slice(1) : rowElements;
              return {
                headers,
                rows: dataRows.map((row) => Array.from(row.cells).map(cellText)),
              };
            });
          }, tableSelector);
          return { ...(await initialState()), tables: tables as BrowserTable[] };
        }
        case 'screenshot': {
          const buffer = await page.screenshot({
            fullPage: action.fullPage ?? false,
            type: 'png',
            timeout: timeoutMs,
          });
          return { ...(await initialState()), screenshot: Buffer.from(buffer) };
        }
        case 'goBack': {
          await page.goBack({ timeout: timeoutMs });
          await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
          return await initialState();
        }
        case 'goForward': {
          await page.goForward({ timeout: timeoutMs });
          await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
          return await initialState();
        }
        case 'openTab': {
          const newPage = await context.newPage();
          registerPage(newPage);
          activePage = newPage;
          if (action.url) {
            await newPage.goto(action.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
          }
          return { ...(await initialState()), tabs: await listTabs() };
        }
        case 'switchTab': {
          if (!action.tabId) {
            throw new BrowserValidationError('switchTab requires a tabId');
          }
          const match = Array.from(tabs.entries()).find(([, id]) => id === action.tabId);
          if (!match || match[0].isClosed()) {
            throw new BrowserValidationError(`Tab ${action.tabId} not found`);
          }
          activePage = match[0];
          await activePage.bringToFront().catch(() => {});
          return { ...(await initialState()), tabs: await listTabs() };
        }
        case 'closeTab': {
          if (!action.tabId) {
            throw new BrowserValidationError('closeTab requires a tabId');
          }
          const match = Array.from(tabs.entries()).find(([, id]) => id === action.tabId);
          if (!match) {
            throw new BrowserValidationError(`Tab ${action.tabId} not found`);
          }
          const [targetPage] = match;
          tabs.delete(targetPage);
          if (!targetPage.isClosed()) {
            await targetPage.close();
          }
          if (activePage === targetPage) {
            activePage = null;
          }
          return { ...(await initialState()), tabs: await listTabs() };
        }
        case 'listTabs': {
          return { ...(await initialState()), tabs: await listTabs() };
        }
        case 'fillForm': {
          if (!action.fields || action.fields.length === 0) {
            throw new BrowserValidationError('fillForm requires fields');
          }
          for (const field of action.fields) {
            await page.locator(field.selector).first().fill(field.value, { timeout: timeoutMs });
          }
          if (action.submitSelector) {
            await page.locator(action.submitSelector).first().click({ timeout: timeoutMs });
            await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
          }
          return await initialState();
        }
        default:
          throw new BrowserValidationError(`Unsupported browser action: ${String(action.type)}`);
      }
    } catch (error) {
      if (error instanceof BrowserValidationError) {
        throw error;
      }
      throw mapPlaywrightError(error);
    }
  }

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    tabs.clear();
    activePage = null;
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  return { execute, close };
}

/**
 * Playwright-backed engine. Loaded lazily so the API process boots without a
 * browser installed; a missing package or Chromium binary surfaces as a
 * {@link BrowserUnavailableError} with the install hint instead of a silent
 * fake success.
 */
export function createPlaywrightBrowserEngine(
  options: PlaywrightEngineOptions = {},
): BrowserEngine {
  const load = options.loadModule ?? defaultLoadModule;

  return {
    name: 'playwright',
    async isAvailable() {
      try {
        const playwright = load();
        const executable = playwright.chromium.executablePath();
        return typeof executable === 'string' && executable.length > 0 && fs.existsSync(executable);
      } catch {
        return false;
      }
    },
    async launch(launchOptions: BrowserEngineLaunchOptions): Promise<BrowserEngineSession> {
      let playwright: PlaywrightLike;
      try {
        playwright = load();
      } catch (error) {
        if (error instanceof BrowserUnavailableError) {
          throw error;
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new BrowserUnavailableError(`Browser engine unavailable: ${detail}`);
      }
      const headless = options.headless ?? launchOptions.settings.headless;
      let browser: Browser;
      try {
        browser = await playwright.chromium.launch({ headless });
      } catch (error) {
        if (isMissingBrowserError(error)) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new BrowserUnavailableError(`${INSTALL_HINT} (${detail})`);
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new BrowserUnavailableError(`Failed to launch browser: ${detail}`);
      }
      try {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 720 },
        });
        const timeoutMs = launchOptions.settings.stepTimeoutMs;
        context.setDefaultTimeout(timeoutMs);
        context.setDefaultNavigationTimeout(timeoutMs);
        await context.route('**/*', async (route) => {
          const requestUrl = route.request().url();
          if (!/^https?:/i.test(requestUrl)) {
            await route.abort('blockedbyclient').catch(() => {});
            return;
          }
          try {
            const decision = await launchOptions.checkUrl(requestUrl);
            if (!decision.allowed) {
              await route.abort('blockedbyclient').catch(() => {});
              return;
            }
          } catch {
            await route.abort('blockedbyclient').catch(() => {});
            return;
          }
          await route.continue().catch(() => {});
        });
        return createPlaywrightSession(browser, context);
      } catch (error) {
        await browser.close().catch(() => {});
        const detail = error instanceof Error ? error.message : String(error);
        throw new BrowserUnavailableError(`Failed to initialize browser context: ${detail}`);
      }
    },
  };
}
