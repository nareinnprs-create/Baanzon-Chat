import { promises as fs } from 'fs';

/**
 * Reusable upload scanning seam: magic-byte validation for the common binary
 * types plus an optional external antivirus/malware scanner (UPLOAD_SCAN_URL).
 * When a scanner is configured, scanner failures fail closed (503) rather than
 * letting an unscanned file through.
 */

const SIGNATURES: Record<string, Array<[number, number[]]>> = {
  'image/png': [[0, [0x89, 0x50, 0x4e, 0x47]]],
  'image/jpeg': [[0, [0xff, 0xd8, 0xff]]],
  'image/gif': [[0, [0x47, 0x49, 0x46, 0x38]]],
  'image/webp': [[0, [0x52, 0x49, 0x46, 0x46]]],
  'application/pdf': [[0, [0x25, 0x50, 0x44, 0x46]]],
};

const TEXTISH =
  /\.(txt|md|json|csv|xml|html?|js|ts|jsx|tsx|py|css|ya?ml|sh|sql|rb|go|java|c|cpp)$/i;

export class UploadScanError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, code: string, statusCode = 400) {
    super(message);
    this.name = 'UploadScanError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ScanUploadInput {
  path?: string;
  buffer?: Buffer;
  mimetype?: string;
  originalname?: string;
  size?: number;
}

export interface ScanUploadOptions {
  scannerUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  skipMagicBytes?: boolean;
  /** Overrides UPLOAD_SCAN_REQUIRED for this call (tests / explicit callers). */
  required?: boolean;
}

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

export function isUploadScanRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return TRUTHY.has(
    String(env.UPLOAD_SCAN_REQUIRED ?? '')
      .trim()
      .toLowerCase(),
  );
}

export interface UploadScanConfigStatus {
  scannerConfigured: boolean;
  required: boolean;
  /** True when uploads without a configured scanner are rejected. */
  failClosed: boolean;
}

export function getUploadScanConfigStatus(
  env: NodeJS.ProcessEnv = process.env,
): UploadScanConfigStatus {
  const scannerConfigured = Boolean(env.UPLOAD_SCAN_URL?.trim());
  const required = isUploadScanRequired(env);
  return { scannerConfigured, required, failClosed: required && !scannerConfigured };
}

/**
 * Emits an operator-visible startup warning describing the upload scan posture.
 * With UPLOAD_SCAN_REQUIRED unset only magic-byte validation runs; with it set
 * and no scanner URL every upload fails closed with 503.
 */
export function warnUploadScanConfig(
  logger: Pick<Console, 'warn'> = console,
  env: NodeJS.ProcessEnv = process.env,
): UploadScanConfigStatus {
  const status = getUploadScanConfigStatus(env);
  if (status.scannerConfigured) {
    return status;
  }
  if (status.required) {
    logger.warn(
      '[upload-scan] UPLOAD_SCAN_REQUIRED is enabled but UPLOAD_SCAN_URL is not configured; uploads will be rejected with 503 until a scanner is configured.',
    );
  } else {
    logger.warn(
      '[upload-scan] UPLOAD_SCAN_URL is not configured; external malware scanning is disabled (magic-byte validation only). Set UPLOAD_SCAN_REQUIRED=true to fail closed.',
    );
  }
  return status;
}

export interface UploadScanResult {
  safe: boolean;
  scanner: 'skipped' | 'clean' | 'infected' | 'unavailable';
  magicError?: string;
  detail?: string;
}

/** Checks the leading bytes against the claimed MIME type. Returns an error string or null. */
export function validateUploadMagicBytes(
  header: Buffer,
  mimetype = '',
  originalname = '',
): string | null {
  const sigs = SIGNATURES[mimetype];
  if (!sigs) {
    if ((mimetype || '').startsWith('text/') || TEXTISH.test(originalname)) {
      return null;
    }
    return null;
  }
  for (const [offset, bytes] of sigs) {
    if (bytes.every((byte, index) => header[offset + index] === byte)) {
      return null;
    }
  }
  if (mimetype === 'image/webp' && header.slice(8, 12).toString('ascii') === 'WEBP') {
    return null;
  }
  return 'File content does not match its claimed type - upload rejected.';
}

async function readHeader(input: ScanUploadInput): Promise<Buffer | null> {
  if (input.buffer) {
    return input.buffer.subarray(0, 16);
  }
  if (!input.path) {
    return null;
  }
  const handle = await fs.open(input.path, 'r');
  try {
    const header = Buffer.alloc(16);
    await handle.read(header, 0, 16, 0);
    return header;
  } finally {
    await handle.close();
  }
}

async function readFullBuffer(input: ScanUploadInput): Promise<Buffer> {
  if (input.buffer) {
    return input.buffer;
  }
  if (!input.path) {
    return Buffer.alloc(0);
  }
  return fs.readFile(input.path);
}

function isScannerClean(payload: unknown): boolean | null {
  if (payload == null || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.clean === 'boolean') {
    return record.clean;
  }
  if (typeof record.malicious === 'boolean') {
    return !record.malicious;
  }
  if (typeof record.infected === 'boolean') {
    return !record.infected;
  }
  if (typeof record.verdict === 'string') {
    const verdict = record.verdict.toLowerCase();
    if (verdict === 'clean' || verdict === 'ok' || verdict === 'benign') {
      return true;
    }
    if (verdict === 'infected' || verdict === 'malicious' || verdict === 'virus') {
      return false;
    }
  }
  return null;
}

export async function scanUpload(
  input: ScanUploadInput,
  options: ScanUploadOptions = {},
): Promise<UploadScanResult> {
  if (!options.skipMagicBytes) {
    const header = await readHeader(input);
    const magicError =
      header == null
        ? null
        : validateUploadMagicBytes(header, input.mimetype ?? '', input.originalname ?? '');
    if (magicError) {
      return { safe: false, scanner: 'skipped', magicError };
    }
  }

  const scannerUrl = options.scannerUrl?.trim();
  if (!scannerUrl) {
    if (options.required ?? isUploadScanRequired()) {
      return {
        safe: false,
        scanner: 'unavailable',
        detail: 'Upload scanning is required but UPLOAD_SCAN_URL is not configured',
      };
    }
    return { safe: true, scanner: 'skipped' };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const buffer = await readFullBuffer(input);
    const response = await fetchImpl(scannerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Baanzon-Upload-Scanner/1.0',
      },
      body: JSON.stringify({
        filename: input.originalname ?? '',
        mimetype: input.mimetype ?? '',
        size: input.size ?? buffer.length,
        contentBase64: buffer.toString('base64'),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        safe: false,
        scanner: 'unavailable',
        detail: `Scanner responded with HTTP ${response.status}`,
      };
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { safe: false, scanner: 'unavailable', detail: 'Scanner returned invalid JSON' };
    }
    const clean = isScannerClean(payload);
    if (clean == null) {
      return { safe: false, scanner: 'unavailable', detail: 'Scanner returned an unknown verdict' };
    }
    return clean
      ? { safe: true, scanner: 'clean' }
      : { safe: false, scanner: 'infected', detail: 'Upload rejected by malware scanner' };
  } catch (error) {
    return {
      safe: false,
      scanner: 'unavailable',
      detail: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Throws UploadScanError when the file is unsafe or the configured scanner cannot confirm it. */
export async function assertSafeUpload(
  input: ScanUploadInput,
  options: ScanUploadOptions = {},
): Promise<UploadScanResult> {
  const result = await scanUpload(input, options);
  if (result.safe) {
    return result;
  }
  if (result.magicError) {
    throw new UploadScanError(result.magicError, 'upload_type_mismatch', 400);
  }
  if (result.scanner === 'infected') {
    throw new UploadScanError(
      result.detail ?? 'Upload rejected by malware scanner',
      'upload_infected',
      400,
    );
  }
  throw new UploadScanError(
    'Upload scanning service is unavailable',
    'upload_scan_unavailable',
    503,
  );
}
