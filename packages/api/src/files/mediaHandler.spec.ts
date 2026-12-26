import type { Response } from 'express';
import type { AnalyzeMediaFileRecord } from './mediaHandler';
import type { ServerRequest } from '~/types/http';
import { handleAnalyzeMediaFileRequest } from './mediaHandler';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);

const jsonResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(payload),
});

interface MockRes {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
  status: jest.Mock;
  json: jest.Mock;
  setHeader: jest.Mock;
}

function mockRes(): Response & MockRes {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
  } as Response & MockRes;
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((data: unknown) => {
    res.body = data;
    return res;
  });
  res.setHeader = jest.fn((name: string, value: string) => {
    res.headers[name.toLowerCase()] = value;
    return res;
  });
  return res;
}

function mockReq(
  file: AnalyzeMediaFileRecord,
  overrides: { body?: unknown; query?: unknown } = {},
): ServerRequest {
  return {
    user: { id: 'owner-1' },
    params: { file_id: file.file_id },
    body: overrides.body ?? {},
    query: overrides.query ?? {},
    fileAccess: { file },
  } as unknown as Partial<ServerRequest> as ServerRequest;
}

const cachedAnalysis = {
  kind: 'image' as const,
  mimeType: 'image/png',
  transcript: 'Cached text',
  summary: 'Cached summary',
  segments: [],
};

describe('handleAnalyzeMediaFileRequest caching', () => {
  it('returns a persisted analysis without reading the file or calling upstream', async () => {
    const readFile = jest.fn();
    const saveAnalysis = jest.fn();
    const fetchImpl = jest.fn();
    const res = mockRes();
    const file: AnalyzeMediaFileRecord = {
      file_id: 'file-1',
      filename: 'shot.png',
      type: 'image/png',
      metadata: { mediaAnalysis: { ...cachedAnalysis, analyzedAt: '2026-01-01T00:00:00.000Z' } },
    };

    await handleAnalyzeMediaFileRequest(mockReq(file), res, {
      readFile,
      saveAnalysis,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      env: {},
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(cachedAnalysis);
    expect(res.headers['x-media-analysis-cached']).toBe('true');
    expect(readFile).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(saveAnalysis).not.toHaveBeenCalled();
  });

  it('ignores malformed cached metadata and analyzes fresh', async () => {
    const readFile = jest.fn(async () => PNG);
    const saveAnalysis = jest.fn();
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        choices: [{ message: { content: '{"summary":"Fresh","transcript":"T","segments":[]}' } }],
      }),
    );
    const res = mockRes();
    const file: AnalyzeMediaFileRecord = {
      file_id: 'file-2',
      filename: 'shot.png',
      type: 'image/png',
      metadata: { mediaAnalysis: { kind: 'image', summary: 42 } },
    };

    await handleAnalyzeMediaFileRequest(mockReq(file), res, {
      readFile,
      saveAnalysis,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveVisionModels: () => ['vision-1'],
      env: { OPRAIZ_BASEURL: 'https://gateway.test/v1', OPRAIZ_API_KEY: 'key' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ summary: 'Fresh', transcript: 'T' });
    expect(res.headers['x-media-analysis-cached']).toBe('false');
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(saveAnalysis).toHaveBeenCalledWith(
      'file-2',
      expect.objectContaining({ summary: 'Fresh' }),
    );
  });

  it('bypasses the cache when force is requested and persists the new result', async () => {
    const readFile = jest.fn(async () => PNG);
    const saveAnalysis = jest.fn();
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        choices: [{ message: { content: '{"summary":"Updated","transcript":"T","segments":[]}' } }],
      }),
    );
    const res = mockRes();
    const file: AnalyzeMediaFileRecord = {
      file_id: 'file-3',
      filename: 'shot.png',
      type: 'image/png',
      metadata: { mediaAnalysis: cachedAnalysis },
    };

    await handleAnalyzeMediaFileRequest(mockReq(file, { body: { force: true } }), res, {
      readFile,
      saveAnalysis,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveVisionModels: () => ['vision-1'],
      env: { OPRAIZ_BASEURL: 'https://gateway.test/v1', OPRAIZ_API_KEY: 'key' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ summary: 'Updated' });
    expect(res.headers['x-media-analysis-cached']).toBe('false');
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(saveAnalysis).toHaveBeenCalledWith(
      'file-3',
      expect.objectContaining({ summary: 'Updated', kind: 'image', mimeType: 'image/png' }),
    );
  });

  it('accepts force through the query string', async () => {
    const readFile = jest.fn(async () => PNG);
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        choices: [
          { message: { content: '{"summary":"Query forced","transcript":"","segments":[]}' } },
        ],
      }),
    );
    const res = mockRes();
    const file: AnalyzeMediaFileRecord = {
      file_id: 'file-4',
      filename: 'shot.png',
      type: 'image/png',
      metadata: { mediaAnalysis: cachedAnalysis },
    };

    await handleAnalyzeMediaFileRequest(mockReq(file, { query: { force: 'true' } }), res, {
      readFile,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      resolveVisionModels: () => ['vision-1'],
      env: { OPRAIZ_BASEURL: 'https://gateway.test/v1', OPRAIZ_API_KEY: 'key' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ summary: 'Query forced' });
    expect(readFile).toHaveBeenCalledTimes(1);
  });
});
