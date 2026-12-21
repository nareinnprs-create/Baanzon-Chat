import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserEngine, BrowserEngineSession } from './types';
import type { BrowserAgentSettings } from './config';
import { createPlaywrightBrowserEngine } from './engine';
import { checkUrlPolicy } from './policy';

function chromiumAvailable(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- integration test skips when Playwright is absent
    const playwright = require('playwright') as {
      chromium: { executablePath(): string };
    };
    const executable = playwright.chromium.executablePath();
    return typeof executable === 'string' && executable.length > 0 && fs.existsSync(executable);
  } catch {
    return false;
  }
}

const hasChromium = chromiumAvailable();
const describeWithBrowser = hasChromium ? describe : describe.skip;

const FIXTURE_HTML = `<!doctype html>
<html>
  <head><title>Fixture Page</title></head>
  <body>
    <h1 id="heading">Hello Browser</h1>
    <a id="link-one" href="/second">Second page</a>
    <a id="link-two" href="/third">Third page</a>
    <table>
      <thead><tr><th>Name</th><th>Value</th></tr></thead>
      <tbody>
        <tr><td>Alpha</td><td>1</td></tr>
        <tr><td>Beta</td><td>2</td></tr>
      </tbody>
    </table>
    <form id="demo-form" action="/submitted" method="get">
      <input id="name" name="name" />
      <select id="color" name="color">
        <option value="red">Red</option>
        <option value="blue">Blue</option>
      </select>
      <button id="submit" type="submit">Submit</button>
    </form>
    <button id="toggle" type="button" onclick="document.getElementById('result').textContent='clicked'">Toggle</button>
    <div id="result"></div>
  </body>
</html>`;

const SECOND_HTML =
  '<!doctype html><html><head><title>Second Page</title></head><body><p>Second body</p></body></html>';

function startFixtureServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url?.startsWith('/second')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SECOND_HTML);
        return;
      }
      if (req.url?.startsWith('/submitted')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<!doctype html><html><head><title>Submitted</title></head><body>${req.url}</body></html>`,
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FIXTURE_HTML);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

describeWithBrowser('playwright browser engine integration', () => {
  let server: http.Server;
  let baseUrl: string;
  let settings: BrowserAgentSettings;
  let engine: BrowserEngine;
  let session: BrowserEngineSession;

  beforeAll(async () => {
    const fixture = await startFixtureServer();
    server = fixture.server;
    baseUrl = fixture.baseUrl;
    settings = {
      enabled: true,
      allowedOrigins: [baseUrl],
      allowPrivateNetwork: true,
      maxSteps: 20,
      stepTimeoutMs: 8000,
      runTimeoutMs: 30000,
      maxOutputChars: 20000,
      screenshotDir: '/tmp/browser-agent-test',
      headless: true,
    };
    engine = createPlaywrightBrowserEngine();
    session = await engine.launch({
      settings,
      checkUrl: async (url) => {
        const result = await checkUrlPolicy(url, settings);
        return result.allowed ? { allowed: true } : { allowed: false, reason: result.error };
      },
    });
  });

  afterAll(async () => {
    await session?.close();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  const run = (action: Parameters<BrowserEngineSession['execute']>[0]) =>
    session.execute(action, { signal: new AbortController().signal, timeoutMs: 8000 });

  it('navigates, extracts text, links and tables', async () => {
    const nav = await run({ type: 'navigate', url: baseUrl });
    expect(nav.title).toBe('Fixture Page');
    expect(nav.url).toBe(`${baseUrl}/`);

    const text = await run({ type: 'extractText', selector: '#heading' });
    expect(text.text).toContain('Hello Browser');

    const links = await run({ type: 'extractLinks' });
    expect(links.links?.some((link) => link.href === `${baseUrl}/second`)).toBe(true);

    const tables = await run({ type: 'extractTables' });
    expect(tables.tables?.[0].headers).toEqual(['Name', 'Value']);
    expect(tables.tables?.[0].rows).toEqual([
      ['Alpha', '1'],
      ['Beta', '2'],
    ]);
  });

  it('clicks, types, selects, fills forms, scrolls and captures screenshots', async () => {
    await run({ type: 'click', selector: '#toggle' });
    const result = await run({ type: 'extractText', selector: '#result' });
    expect(result.text).toBe('clicked');

    await run({ type: 'type', selector: '#name', text: 'Ada' });
    await run({ type: 'select', selector: '#color', option: 'blue' });
    const screenshot = await run({ type: 'screenshot', fullPage: true });
    expect(screenshot.screenshot?.subarray(0, 4).toString('hex')).toBe('89504e47');

    await run({ type: 'scroll', direction: 'down', amount: 200 });
    const submitted = await run({
      type: 'fillForm',
      fields: [{ selector: '#name', value: 'Grace' }],
      submitSelector: '#submit',
    });
    expect(submitted.url).toContain('/submitted');
    expect(submitted.title).toBe('Submitted');
  });

  it('navigates back/forward and manages tabs', async () => {
    await run({ type: 'navigate', url: baseUrl });
    await run({ type: 'click', selector: '#link-one' });
    const second = await run({ type: 'extractText' });
    expect(second.title).toBe('Second Page');

    const back = await run({ type: 'goBack' });
    expect(back.title).toBe('Fixture Page');
    const forward = await run({ type: 'goForward' });
    expect(forward.title).toBe('Second Page');

    const opened = await run({ type: 'openTab', url: baseUrl });
    expect(opened.tabs?.length).toBe(2);
    const active = opened.tabs?.find((tab) => tab.active);
    expect(active?.title).toBe('Fixture Page');

    const firstTab = opened.tabs?.find((tab) => !tab.active);
    expect(firstTab).toBeTruthy();
    const switched = await run({ type: 'switchTab', tabId: firstTab!.id });
    expect(switched.title).toBe('Second Page');
    const closed = await run({ type: 'closeTab', tabId: firstTab!.id });
    expect(closed.tabs?.length).toBe(1);
    const listed = await run({ type: 'listTabs' });
    expect(listed.tabs?.length).toBe(1);
  });
});
