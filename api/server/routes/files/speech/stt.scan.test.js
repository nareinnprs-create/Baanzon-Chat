const express = require('express');
const request = require('supertest');
const fs = require('fs');

const mockSpeechToText = jest.fn((req, res) => res.status(200).json({ text: 'hello' }));
const mockAssertSafeUpload = jest.fn(async () => ({ safe: true, scanner: 'skipped' }));

jest.mock('~/server/services/Files/Audio', () => ({
  speechToText: (...args) => mockSpeechToText(...args),
}));
jest.mock('~/server/utils/magicBytes', () => {
  class UploadScanError extends Error {
    constructor(message, code, statusCode = 400) {
      super(message);
      this.name = 'UploadScanError';
      this.code = code;
      this.statusCode = statusCode;
    }
  }
  return {
    assertSafeUpload: (...args) => mockAssertSafeUpload(...args),
    UploadScanError,
  };
});
const router = require('./stt');
const { UploadScanError } = require('~/server/utils/magicBytes');
const mockUnlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);

function appWithFile(file) {
  const app = express();
  app.use((req, _res, next) => {
    req.file = file;
    next();
  });
  app.use('/', router);
  return app;
}

describe('speech STT upload scan seam', () => {
  const originalUrl = process.env.UPLOAD_SCAN_URL;
  const originalTimeout = process.env.UPLOAD_SCAN_TIMEOUT_MS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAssertSafeUpload.mockResolvedValue({ safe: true, scanner: 'skipped' });
    mockUnlink.mockResolvedValue(undefined);
  });

  afterAll(() => {
    mockUnlink.mockRestore();
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.UPLOAD_SCAN_URL;
    else process.env.UPLOAD_SCAN_URL = originalUrl;
    if (originalTimeout === undefined) delete process.env.UPLOAD_SCAN_TIMEOUT_MS;
    else process.env.UPLOAD_SCAN_TIMEOUT_MS = originalTimeout;
  });

  it('scans audio uploads with the configured scanner before transcription', async () => {
    process.env.UPLOAD_SCAN_URL = 'https://scanner.internal/scan';
    process.env.UPLOAD_SCAN_TIMEOUT_MS = '5000';
    const file = {
      path: '/tmp/audio.webm',
      mimetype: 'audio/webm',
      originalname: 'audio.webm',
      size: 12,
    };
    const res = await request(appWithFile(file)).post('/');
    expect(res.status).toBe(200);
    expect(mockAssertSafeUpload).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/tmp/audio.webm', mimetype: 'audio/webm' }),
      expect.objectContaining({ scannerUrl: 'https://scanner.internal/scan', timeoutMs: 5000 }),
    );
    expect(mockSpeechToText).toHaveBeenCalledTimes(1);
  });

  it('rejects and cleans up infected/unavailable audio uploads', async () => {
    mockAssertSafeUpload.mockRejectedValueOnce(
      new UploadScanError('Upload rejected by malware scanner', 'upload_infected', 400),
    );
    const file = {
      path: '/tmp/audio.webm',
      mimetype: 'audio/webm',
      originalname: 'audio.webm',
      size: 12,
    };
    const res = await request(appWithFile(file)).post('/');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'upload_infected' });
    expect(mockSpeechToText).not.toHaveBeenCalled();
    expect(mockUnlink).toHaveBeenCalledWith('/tmp/audio.webm');

    mockAssertSafeUpload.mockRejectedValueOnce(
      new UploadScanError('Upload scanning service is unavailable', 'upload_scan_unavailable', 503),
    );
    const unavailable = await request(appWithFile(file)).post('/');
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toMatchObject({ code: 'upload_scan_unavailable' });
    expect(mockSpeechToText).not.toHaveBeenCalled();
  });
});
