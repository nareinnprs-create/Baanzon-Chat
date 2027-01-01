import express from 'express';
import request from 'supertest';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createDataLabQueryHandler } from './query';

const columns = [
  { key: 'name', label: 'Name', type: 'string' },
  { key: 'amount', label: 'Amount', type: 'number' },
];

function appWith(options: Parameters<typeof createDataLabQueryHandler>[0]) {
  const handler = createDataLabQueryHandler(options);
  const app = express();
  app.use(express.json());
  app.post('/query', (req, res) => {
    void handler(req as unknown as ServerRequest, res as unknown as Response);
  });
  return app;
}

const okModel = (content: string) =>
  jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  })) as unknown as typeof fetch;

describe('createDataLabQueryHandler', () => {
  it('uses the configured gateway model chain first', async () => {
    const fetchImpl = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      if (body.model === 'model-a') {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  filters: [{ column: 'amount', operator: 'greaterThan', value: '10' }],
                  derived: [{ column: 'amount', mode: 'cumulative' }],
                  sort: { column: 'amount', direction: 'desc' },
                  chartKind: 'bar',
                  explanation: 'Large rows.',
                }),
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;
    const app = appWith({
      modelChain: ['model-a', 'model-b'],
      gateway: { baseUrl: 'https://gateway.test/v1', apiKey: 'key' },
      fetchImpl,
      env: {},
    });

    const res = await request(app).post('/query').send({ query: 'rows over 10', columns });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      filters: [{ column: 'amount', operator: 'greaterThan', value: '10' }],
      sort: { key: 'amount', direction: 'desc' },
      chartKind: 'bar',
    });
    expect((fetchImpl as unknown as jest.Mock).mock.calls[0][0]).toBe(
      'https://gateway.test/v1/chat/completions',
    );
  });

  it('falls back to Cloudflare when the gateway fails and no gateway is configured', async () => {
    const fetchImpl = okModel(
      '{"filters":[],"derived":[],"sort":null,"chartKind":null,"explanation":""}',
    );
    const app = appWith({
      cloudflare: { accountId: 'acct', apiToken: 'token' },
      fetchImpl,
      env: {},
    });
    const res = await request(app).post('/query').send({ query: 'x', columns });
    expect(res.status).toBe(200);
    expect((fetchImpl as unknown as jest.Mock).mock.calls[0][0]).toContain(
      'accounts/acct/ai/v1/chat/completions',
    );
  });

  it('answers 503 only when neither gateway nor Cloudflare is configured', async () => {
    const app = appWith({ env: {} });
    const res = await request(app).post('/query').send({ query: 'x', columns });
    expect(res.status).toBe(503);
  });

  it('validates input, malformed answers and provider failures', async () => {
    const invalid = await request(appWith({ env: {} }))
      .post('/query')
      .send({ columns });
    expect(invalid.status).toBe(400);

    const noJson = appWith({
      cloudflare: { accountId: 'acct', apiToken: 'token' },
      fetchImpl: okModel('sorry'),
      env: {},
    });
    expect((await request(noJson).post('/query').send({ query: 'x', columns })).status).toBe(422);

    const badJson = appWith({
      cloudflare: { accountId: 'acct', apiToken: 'token' },
      fetchImpl: okModel('{not json}'),
      env: {},
    });
    expect((await request(badJson).post('/query').send({ query: 'x', columns })).status).toBe(422);

    const failed = appWith({
      cloudflare: { accountId: 'acct', apiToken: 'token' },
      fetchImpl: jest.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({}),
      })) as unknown as typeof fetch,
      env: {},
    });
    expect((await request(failed).post('/query').send({ query: 'x', columns })).status).toBe(502);

    const thrown = appWith({
      cloudflare: { accountId: 'acct', apiToken: 'token' },
      fetchImpl: jest.fn(async () => {
        throw new Error('network');
      }) as unknown as typeof fetch,
      env: {},
    });
    expect((await request(thrown).post('/query').send({ query: 'x', columns })).status).toBe(502);
  });
});
