import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { BrowserAgentSettings } from './config';
import { createDiskBrowserArtifactStore } from './artifacts';
import { createPlaywrightBrowserEngine } from './engine';
import { BrowserUnavailableError } from './errors';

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

describe('playwright browser engine availability', () => {
  it('surfaces a clear unavailable error when playwright is not installed', async () => {
    const engine = createPlaywrightBrowserEngine({
      loadModule: () => {
        throw new Error('Cannot find module playwright');
      },
    });
    await expect(engine.isAvailable()).resolves.toBe(false);
    await expect(
      engine.launch({ settings, checkUrl: async () => ({ allowed: true }) }),
    ).rejects.toBeInstanceOf(BrowserUnavailableError);
  });

  it('maps a missing chromium binary to an actionable install hint', async () => {
    const engine = createPlaywrightBrowserEngine({
      loadModule: () =>
        ({
          chromium: {
            executablePath: () => '/missing/chrome',
            launch: async () => {
              throw new Error(
                "browserType.launch: Executable doesn't exist at /missing/chrome. Please run the following command to download new browsers: npx playwright install",
              );
            },
          },
        }) as never,
    });
    await expect(
      engine.launch({ settings, checkUrl: async () => ({ allowed: true }) }),
    ).rejects.toThrow(/npx playwright install chromium/);
  });

  it('reports available only when the executable path exists', async () => {
    const engine = createPlaywrightBrowserEngine({
      loadModule: () =>
        ({
          chromium: {
            executablePath: () => '/missing/chrome',
            launch: async () => {
              throw new Error('unused');
            },
          },
        }) as never,
    });
    await expect(engine.isAvailable()).resolves.toBe(false);
  });
});

describe('disk browser artifact store', () => {
  it('writes screenshots under the configured dir and blocks path traversal reads', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'browser-agent-artifacts-'));
    try {
      const store = createDiskBrowserArtifactStore(dir);
      const saved = await store.saveScreenshot({
        runId: 'run-1',
        stepId: 'step-2',
        data: Buffer.from('png'),
      });
      expect(saved.path).toBe('run-1/step-2.png');
      const data = await store.readScreenshot(saved.path, { dir });
      expect(data?.toString()).toBe('png');
      expect(await store.readScreenshot('../escape.png', { dir })).toBeNull();
      expect(await store.readScreenshot('run-1/missing.png', { dir })).toBeNull();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
