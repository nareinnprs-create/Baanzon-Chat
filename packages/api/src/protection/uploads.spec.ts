import os from 'os';
import path from 'path';
import { promises as fs } from 'fs';
import {
  assertSafeUpload,
  scanUpload,
  UploadScanError,
  validateUploadMagicBytes,
  warnUploadScanConfig,
} from './uploads';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
]);

function okResponse(payload: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as unknown as Response;
}

describe('upload scanning seam', () => {
  let tmpDir: string;
  let pngPath: string;
  let fakePngPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'upload-scan-'));
    pngPath = path.join(tmpDir, 'real.png');
    fakePngPath = path.join(tmpDir, 'fake.png');
    await fs.writeFile(pngPath, PNG_HEADER);
    await fs.writeFile(fakePngPath, Buffer.from('MZ executable pretending to be png'));
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('validates magic bytes for known binary types and lets text pass', () => {
    expect(validateUploadMagicBytes(PNG_HEADER, 'image/png')).toBeNull();
    expect(validateUploadMagicBytes(Buffer.from('not a png'), 'image/png')).toContain(
      'does not match',
    );
    expect(validateUploadMagicBytes(Buffer.from('hello'), 'text/plain', 'notes.txt')).toBeNull();
  });

  it('flags a polyglot/renamed executable when scanning a path', async () => {
    const result = await scanUpload({ path: fakePngPath, mimetype: 'image/png' });
    expect(result.safe).toBe(false);
    expect(result.magicError).toContain('does not match');
  });

  it('skips the external scanner when UPLOAD_SCAN_URL is not configured', async () => {
    const fetchImpl = jest.fn();
    const result = await scanUpload(
      { path: pngPath, mimetype: 'image/png', originalname: 'real.png' },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result).toEqual({ safe: true, scanner: 'skipped' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends configured uploads to the AV scanner and accepts a clean verdict', async () => {
    const fetchImpl = jest.fn(async () => okResponse({ clean: true }));
    const result = await scanUpload(
      { path: pngPath, mimetype: 'image/png', originalname: 'real.png' },
      { scannerUrl: 'https://scanner.test/scan', fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result).toEqual({ safe: true, scanner: 'clean' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://scanner.test/scan');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ filename: 'real.png', mimetype: 'image/png' });
    expect(Buffer.from(body.contentBase64, 'base64').equals(PNG_HEADER)).toBe(true);
  });

  it('rejects infected files and fails closed when the scanner errors or is unavailable', async () => {
    const infected = jest.fn(async () => okResponse({ clean: false }));
    await expect(
      assertSafeUpload(
        { buffer: PNG_HEADER, mimetype: 'image/png', originalname: 'real.png' },
        { scannerUrl: 'https://scanner.test/scan', fetchImpl: infected as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ name: 'UploadScanError', code: 'upload_infected', statusCode: 400 });

    const failing = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(
      assertSafeUpload(
        { buffer: PNG_HEADER, mimetype: 'image/png' },
        { scannerUrl: 'https://scanner.test/scan', fetchImpl: failing as unknown as typeof fetch },
      ),
    ).rejects.toMatchObject({ code: 'upload_scan_unavailable', statusCode: 503 });

    const badStatus = jest.fn(async () => ({ ok: false, status: 500 }) as Response);
    await expect(
      assertSafeUpload(
        { buffer: PNG_HEADER, mimetype: 'image/png' },
        {
          scannerUrl: 'https://scanner.test/scan',
          fetchImpl: badStatus as unknown as typeof fetch,
        },
      ),
    ).rejects.toBeInstanceOf(UploadScanError);
  });

  it('throws a type-mismatch error for bad magic bytes through assertSafeUpload', async () => {
    await expect(
      assertSafeUpload({ buffer: Buffer.from('nope'), mimetype: 'application/pdf' }),
    ).rejects.toMatchObject({ code: 'upload_type_mismatch', statusCode: 400 });
  });

  it('fails closed when UPLOAD_SCAN_REQUIRED is set without a scanner URL', async () => {
    const previous = process.env.UPLOAD_SCAN_REQUIRED;
    process.env.UPLOAD_SCAN_REQUIRED = 'true';
    try {
      await expect(
        assertSafeUpload({ buffer: PNG_HEADER, mimetype: 'image/png', originalname: 'real.png' }),
      ).rejects.toMatchObject({ code: 'upload_scan_unavailable', statusCode: 503 });
      await expect(
        scanUpload(
          { buffer: PNG_HEADER, mimetype: 'image/png', originalname: 'real.png' },
          { required: false },
        ),
      ).resolves.toEqual({ safe: true, scanner: 'skipped' });
    } finally {
      if (previous === undefined) delete process.env.UPLOAD_SCAN_REQUIRED;
      else process.env.UPLOAD_SCAN_REQUIRED = previous;
    }
  });

  it('warns at startup about missing scanner and required-scanner posture', () => {
    const warn = jest.fn();
    expect(warnUploadScanConfig({ warn }, {})).toEqual({
      scannerConfigured: false,
      required: false,
      failClosed: false,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('malware scanning is disabled'));

    warn.mockClear();
    expect(warnUploadScanConfig({ warn }, { UPLOAD_SCAN_REQUIRED: '1' })).toEqual({
      scannerConfigured: false,
      required: true,
      failClosed: true,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('rejected with 503'));

    warn.mockClear();
    expect(
      warnUploadScanConfig(
        { warn },
        { UPLOAD_SCAN_REQUIRED: 'true', UPLOAD_SCAN_URL: 'https://s' },
      ),
    ).toEqual({ scannerConfigured: true, required: true, failClosed: false });
    expect(warn).not.toHaveBeenCalled();
  });
});
