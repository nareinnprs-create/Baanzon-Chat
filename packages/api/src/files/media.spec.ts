import fs from 'node:fs';
import {
  analyzeMedia,
  extractVideoFrames,
  parseAnalysisReply,
  resolveMediaType,
  sniffMediaMime,
  summarizeTranscript,
  MEDIA_ANALYSIS_LIMITS,
} from './media';

jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  }),
  { virtual: true },
);

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);
const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(8)]);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

const jsonResponse = (payload: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: () => Promise.resolve(payload),
});

describe('media type detection', () => {
  it('sniffs image, audio and video magic bytes', () => {
    expect(sniffMediaMime(PNG)).toBe('image/png');
    expect(sniffMediaMime(WAV)).toBe('audio/wav');
    expect(sniffMediaMime(MP4)).toBe('video/mp4');
    expect(sniffMediaMime(WEBM)).toBe('video/webm');
  });

  it('prefers same-family declared mime over generic container sniff', () => {
    expect(resolveMediaType(WEBM, 'audio/webm', 'note.webm')).toEqual({
      kind: 'audio',
      mimeType: 'audio/webm',
    });
    expect(resolveMediaType(MP4, 'audio/mp4', 'memo.m4a')).toEqual({
      kind: 'audio',
      mimeType: 'audio/mp4',
    });
    expect(resolveMediaType(MP4, 'video/mp4', 'clip.mp4')).toEqual({
      kind: 'video',
      mimeType: 'video/mp4',
    });
    expect(resolveMediaType(PNG, 'image/jpeg', 'mislabeled.jpg')).toEqual({
      kind: 'image',
      mimeType: 'image/png',
    });
  });

  it('falls back to declared mime, then filename extension, and rejects unknown files', () => {
    expect(resolveMediaType(Buffer.from('not-sniffable'), 'image/png', 'x.png')).toEqual({
      kind: 'image',
      mimeType: 'image/png',
    });
    expect(resolveMediaType(Buffer.from('not-sniffable'), '', 'voice.mp3')).toEqual({
      kind: 'audio',
      mimeType: 'audio/mpeg',
    });
    expect(resolveMediaType(Buffer.from('plain text'), 'text/plain', 'notes.txt')).toBeNull();
  });
});

describe('parseAnalysisReply and summarizeTranscript', () => {
  it('parses fenced JSON replies and falls back to plain text', () => {
    const parsed = parseAnalysisReply(
      '```json\n{"summary":"A receipt","transcript":"Total 120","segments":[]}\n```',
    );
    expect(parsed).toEqual({ summary: 'A receipt', transcript: 'Total 120', segments: [] });

    const plain = parseAnalysisReply('Just a description');
    expect(plain).toEqual({ summary: 'Just a description', transcript: '', segments: [] });
  });

  it('derives a summary from transcript when JSON omits summary', () => {
    const parsed = parseAnalysisReply('{"transcript":"First line. Second line."}');
    expect(parsed.summary).toBe('First line. Second line.');
    expect(parsed.transcript).toBe('First line. Second line.');
  });

  it('builds a deterministic extractive summary within the cap', () => {
    const long = 'First sentence here. Second sentence follows. Third sentence is extra.';
    expect(summarizeTranscript(long, 45)).toBe('First sentence here. Second sentence follows.');
    expect(summarizeTranscript('Short text', 280)).toBe('Short text');
    expect(summarizeTranscript('')).toBe('');
  });
});

describe('extractVideoFrames', () => {
  it('runs ffmpeg with bounded frames and returns JPEG data URLs', async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const runCommand = jest.fn(async (file: string, args: string[]) => {
      calls.push({ file, args });
      const outputPattern = args[args.length - 1];
      for (const index of [1, 2, 3, 4]) {
        const target = outputPattern.replace('%03d', String(index).padStart(3, '0'));
        fs.writeFileSync(target, Buffer.from(`frame-${index}`));
      }
      return { stdout: '', stderr: '' };
    });
    const result = await extractVideoFrames(MP4, 'video/mp4', {
      ffmpegPath: 'custom-ffmpeg',
      maxFrames: 2,
      runCommand: runCommand as never,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.frames).toHaveLength(2);
      expect(result.frames[0]).toEqual({
        dataUrl: `data:image/jpeg;base64,${Buffer.from('frame-1').toString('base64')}`,
        timestampMs: 0,
      });
      expect(result.frames[1].timestampMs).toBe(1000);
    }
    expect(calls[0].file).toBe('custom-ffmpeg');
    expect(calls[0].args).toEqual(
      expect.arrayContaining(['-frames:v', '2', '-vf', "fps=1,scale='min(640,iw)':-2"]),
    );
    expect(calls[0].args[calls[0].args.length - 1]).toContain('frame_%03d.jpg');
  });

  it('reports ffmpeg_unavailable when the binary is missing', async () => {
    const runCommand = jest.fn(async () => {
      const error = new Error('spawn ffmpeg ENOENT') as NodeJS.ErrnoException;
      error.code = 'ENOENT';
      throw error;
    });
    const result = await extractVideoFrames(MP4, 'video/mp4', {
      runCommand: runCommand as never,
    });
    expect(result).toMatchObject({ ok: false, reason: 'ffmpeg_unavailable' });
  });

  it('reports extraction_failed when ffmpeg exits non-zero or writes no frames', async () => {
    const failing = jest.fn(async () => {
      throw new Error('ffmpeg exited with code 1');
    });
    const failed = await extractVideoFrames(MP4, 'video/mp4', {
      runCommand: failing as never,
    });
    expect(failed).toMatchObject({ ok: false, reason: 'extraction_failed' });

    const empty = await extractVideoFrames(MP4, 'video/mp4', {
      runCommand: jest.fn(async () => ({ stdout: '', stderr: '' })) as never,
    });
    expect(empty).toMatchObject({ ok: false, reason: 'empty' });

    const emptyBuffer = await extractVideoFrames(Buffer.alloc(0), 'video/mp4');
    expect(emptyBuffer).toMatchObject({ ok: false, reason: 'empty' });
  });
});

describe('analyzeMedia', () => {
  it('returns 400/413/415 validation errors before touching the gateway', async () => {
    const fetchImpl = jest.fn();
    const empty = await analyzeMedia({
      buffer: Buffer.alloc(0),
      mimeType: 'image/png',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(empty).toMatchObject({ ok: false, status: 400, error: 'MEDIA_EMPTY' });

    const tooLarge = await analyzeMedia({
      buffer: PNG,
      mimeType: 'image/png',
      maxBytes: 4,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(tooLarge).toMatchObject({ ok: false, status: 413, error: 'MEDIA_TOO_LARGE' });

    const unsupported = await analyzeMedia({
      buffer: Buffer.from('plain text'),
      mimeType: 'text/plain',
      filename: 'notes.txt',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(unsupported).toMatchObject({
      ok: false,
      status: 415,
      error: 'UNSUPPORTED_MEDIA_TYPE',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns explicit 503 NOT_CONFIGURED without gateway credentials or vision models', async () => {
    const fetchImpl = jest.fn();
    const noCreds = await analyzeMedia({
      buffer: PNG,
      mimeType: 'image/png',
      visionModels: ['vision-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(noCreds).toMatchObject({ ok: false, status: 503, error: 'NOT_CONFIGURED' });

    const noModels = await analyzeMedia({
      buffer: PNG,
      mimeType: 'image/png',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      visionModels: [],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(noModels).toMatchObject({ ok: false, status: 503, error: 'NOT_CONFIGURED' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('analyzes an image through the vision chain with failover', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 503))
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content:
                  '{"summary":"A login error","transcript":"Invalid password","segments":[]}',
              },
            },
          ],
        }),
      );
    const result = await analyzeMedia({
      buffer: PNG,
      mimeType: 'image/png',
      baseUrl: 'https://gateway.test/v1/',
      apiKey: 'secret',
      visionModels: ['vision-a', 'vision-b'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      ok: true,
      status: 200,
      analysis: {
        kind: 'image',
        mimeType: 'image/png',
        summary: 'A login error',
        transcript: 'Invalid password',
        segments: [],
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('https://gateway.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe('vision-b');
    expect(sent.temperature).toBe(0);
    expect(sent.messages[1].content[1].image_url.url).toBe(
      `data:image/png;base64,${PNG.toString('base64')}`,
    );
  });

  it('transcribes audio, maps timed segments to ms, and summarizes via chat model', async () => {
    const fetchImpl = jest.fn((url: string) => {
      if (url.endsWith('/audio/transcriptions')) {
        return Promise.resolve(
          jsonResponse({
            text: 'Hello team. Welcome to the call.',
            segments: [
              { start: 0, end: 1.5, text: 'Hello team.' },
              { start: 1.5, end: 3.2, text: 'Welcome to the call.' },
            ],
          }),
        );
      }
      return Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'Call greeting.' } }] }),
      );
    });
    const result = await analyzeMedia({
      buffer: WAV,
      mimeType: 'audio/wav',
      filename: 'call.wav',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      audioModels: ['whisper-a'],
      summaryModels: ['summary-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      ok: true,
      status: 200,
      analysis: {
        kind: 'audio',
        mimeType: 'audio/wav',
        transcript: 'Hello team. Welcome to the call.',
        summary: 'Call greeting.',
        segments: [
          { text: 'Hello team.', startMs: 0, endMs: 1500 },
          { text: 'Welcome to the call.', startMs: 1500, endMs: 3200 },
        ],
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [transcribeUrl, transcribeInit] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(transcribeUrl).toBe('https://gateway.test/v1/audio/transcriptions');
    expect((transcribeInit.headers as Record<string, string>).Authorization).toBe('Bearer key');
    expect(transcribeInit.body).toBeInstanceOf(FormData);
    const form = transcribeInit.body as FormData;
    expect(form.get('model')).toBe('whisper-a');
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.get('file')).toBeInstanceOf(File);

    const [, summaryInit] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    const summarySent = JSON.parse(String(summaryInit.body));
    expect(summarySent.model).toBe('summary-a');
  });

  it('analyzes video via transcription and uses extractive summary when no summary model is given', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        result: {
          text: 'Demo of the new dashboard.',
          segments: [{ start: 0, end: 2, text: 'Demo of the new dashboard.' }],
        },
      }),
    );
    const result = await analyzeMedia({
      buffer: MP4,
      mimeType: 'video/mp4',
      filename: 'demo.mp4',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      audioModels: ['whisper-a'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({
      ok: true,
      analysis: {
        kind: 'video',
        mimeType: 'video/mp4',
        transcript: 'Demo of the new dashboard.',
        summary: 'Demo of the new dashboard.',
        segments: [{ text: 'Demo of the new dashboard.', startMs: 0, endMs: 2000 }],
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('extracts video frames and sends them to the vision model alongside transcription', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.endsWith('/audio/transcriptions')) {
        return jsonResponse({
          text: 'Welcome to the product demo.',
          segments: [{ start: 0, end: 2, text: 'Welcome to the product demo.' }],
        });
      }
      return jsonResponse({
        choices: [
          {
            message: {
              content:
                '{"summary":"Dashboard walkthrough","transcript":"Revenue 42","segments":[]}',
            },
          },
        ],
      });
    });
    const extractFramesImpl = jest.fn(async () => ({
      ok: true as const,
      frames: [
        { dataUrl: 'data:image/jpeg;base64,AAAA', timestampMs: 0 },
        { dataUrl: 'data:image/jpeg;base64,BBBB', timestampMs: 1000 },
      ],
    }));
    const result = await analyzeMedia({
      buffer: MP4,
      mimeType: 'video/mp4',
      filename: 'demo.mp4',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      visionModels: ['vision-a'],
      audioModels: ['whisper-a'],
      extractVideoFramesImpl: extractFramesImpl as never,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(extractFramesImpl).toHaveBeenCalledWith(
      MP4,
      'video/mp4',
      expect.objectContaining({ ffmpegPath: undefined }),
    );
    expect(result).toMatchObject({
      ok: true,
      analysis: {
        kind: 'video',
        transcript: 'Welcome to the product demo.',
        summary: 'Dashboard walkthrough',
        frameCount: 2,
        frameAnalysis: 'completed',
      },
    });
    const chatCall = (fetchImpl as jest.Mock).mock.calls.find(([url]: [string]) =>
      url.endsWith('/chat/completions'),
    ) as [string, RequestInit];
    const sent = JSON.parse(String(chatCall[1].body));
    expect(sent.model).toBe('vision-a');
    expect(sent.messages[1].content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          image_url: { url: 'data:image/jpeg;base64,AAAA', detail: 'auto' },
        }),
        expect.objectContaining({
          image_url: { url: 'data:image/jpeg;base64,BBBB', detail: 'auto' },
        }),
      ]),
    );
  });

  it('falls back to transcript-only with explicit frameAnalysis when ffmpeg is unavailable', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        text: 'Spoken explanation.',
        segments: [{ start: 0, end: 1, text: 'Spoken explanation.' }],
      }),
    );
    const result = await analyzeMedia({
      buffer: MP4,
      mimeType: 'video/mp4',
      filename: 'demo.mp4',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      visionModels: ['vision-a'],
      audioModels: ['whisper-a'],
      extractVideoFramesImpl: jest.fn(async () => ({
        ok: false as const,
        reason: 'ffmpeg_unavailable' as const,
        message: 'ffmpeg missing',
      })) as never,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      ok: true,
      analysis: {
        kind: 'video',
        transcript: 'Spoken explanation.',
        frameCount: 0,
        frameAnalysis: 'unavailable',
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('skips frame extraction when disabled and returns NOT_CONFIGURED without media creds', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(jsonResponse({ text: 'Audio only.', segments: [] }));
    const extractFramesImpl = jest.fn();
    const result = await analyzeMedia({
      buffer: MP4,
      mimeType: 'video/mp4',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      visionModels: ['vision-a'],
      audioModels: ['whisper-a'],
      videoFrameExtraction: false,
      extractVideoFramesImpl: extractFramesImpl as never,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(extractFramesImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      analysis: { kind: 'video', frameCount: 0, frameAnalysis: 'skipped' },
    });

    const noCreds = await analyzeMedia({
      buffer: MP4,
      mimeType: 'video/mp4',
      visionModels: ['vision-a'],
      fetchImpl: jest.fn() as unknown as typeof fetch,
    });
    expect(noCreds).toMatchObject({ ok: false, status: 503, error: 'NOT_CONFIGURED' });
  });

  it('uses the existing Workers AI audio chain when CF credentials are configured', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        result: { text: 'Namaste team.', transcription_info: { language: 'hi' } },
      }),
    );
    const result = await analyzeMedia({
      buffer: WAV,
      mimeType: 'audio/wav',
      filename: 'greeting.wav',
      cfAccountId: 'acct-1',
      cfToken: 'cf-token',
      audioModels: ['@cf/openai/whisper-large-v3-turbo'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({
      ok: true,
      analysis: {
        kind: 'audio',
        transcript: 'Namaste team.',
        summary: 'Namaste team.',
        segments: [],
      },
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acct-1/ai/run/@cf/openai/whisper-large-v3-turbo',
    );
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer cf-token');
    const sent = JSON.parse(String(init.body));
    expect(sent.audio).toBe(WAV.toString('base64'));
  });

  it('fails over across audio models and returns 502 without fabricating results', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 503))
      .mockResolvedValueOnce(jsonResponse({ text: '   ', segments: [] }))
      .mockRejectedValueOnce(new Error('network down'));
    const result = await analyzeMedia({
      buffer: WAV,
      mimeType: 'audio/wav',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      audioModels: ['whisper-a', 'whisper-b', 'whisper-c'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      ok: false,
      status: 502,
      error: 'UPSTREAM_ERROR',
      message: 'Could not analyze the audio file right now. Please try again.',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('caps the number of model attempts per request', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({}, false, 500));
    const result = await analyzeMedia({
      buffer: PNG,
      mimeType: 'image/png',
      baseUrl: 'https://gateway.test/v1',
      apiKey: 'key',
      visionModels: ['a', 'b', 'c', 'd', 'e'],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, status: 502, error: 'UPSTREAM_ERROR' });
    expect(fetchImpl).toHaveBeenCalledTimes(MEDIA_ANALYSIS_LIMITS.maxModels);
  });
});
