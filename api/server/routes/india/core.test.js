const mockDb = {
  createIndiaRecord: jest.fn(),
  listIndiaRecords: jest.fn(),
  getIndiaRecord: jest.fn(),
  updateIndiaRecord: jest.fn(),
  deleteIndiaRecord: jest.fn(),
};

const handlerNames = [
  'getLanguages',
  'detectLanguage',
  'transformLanguage',
  'getMessagingStatus',
  'messagingWebhookVerify',
  'messagingWebhook',
  'sendMessage',
  'listConversations',
  'listConversationMessages',
  'getToday',
  'listHabits',
  'createHabit',
  'checkinHabit',
  'listDocuments',
  'deleteDocument',
  'ocrDocument',
  'documentAction',
  'getTrustSettings',
  'updateTrustSettings',
  'redactText',
  'listTrustAudit',
  'verifyCitations',
];

const mockHandlers = {};
for (const name of handlerNames) {
  mockHandlers[name] = jest.fn((req, res) => res.json({ handler: name, params: req.params }));
}

let mockFactoryArgs = null;
const mockCreateIndiaCoreHandlers = jest.fn((...args) => {
  mockFactoryArgs = args;
  return mockHandlers;
});

const mockCreateIndiaCreditEnforcement = jest.fn(() => ({ env: process.env }));
jest.mock('@librechat/api', () => ({
  createIndiaCoreHandlers: (...args) => mockCreateIndiaCoreHandlers(...args),
  createIndiaCreditEnforcement: (...args) => mockCreateIndiaCreditEnforcement(...args),
}));

jest.mock('~/server/middleware/requireJwtAuth', () => (req, res, next) => {
  if (req.headers['x-no-auth'] === '1') {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = { id: 'user-1' };
  return next();
});

jest.mock('~/models', () => mockDb);

const express = require('express');
const request = require('supertest');
const coreRouter = require('./core');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/india', coreRouter);
  return app;
}

describe('India core route wiring', () => {
  beforeEach(() => {
    for (const name of handlerNames) {
      mockHandlers[name].mockClear();
    }
  });

  it('constructs handlers with the shared db store and credit enforcement', () => {
    expect(mockFactoryArgs).toEqual([
      { db: mockDb, enforcement: { env: process.env } },
    ]);
    expect(typeof coreRouter).toBe('function');
  });

  it('keeps webhook routes public and signs/verifies them in the handler', async () => {
    const app = buildApp();
    const post = await request(app)
      .post('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1')
      .send({ entry: [] });
    expect(post.status).toBe(200);
    expect(post.body.handler).toBe('messagingWebhook');
    expect(mockHandlers.messagingWebhook).toHaveBeenCalledTimes(1);

    const get = await request(app)
      .get('/api/india/messaging/whatsapp/webhook')
      .set('x-no-auth', '1');
    expect(get.status).toBe(200);
    expect(get.body.handler).toBe('messagingWebhookVerify');
  });

  it.each([
    ['get', '/api/india/language/languages', 'getLanguages'],
    ['post', '/api/india/language/detect', 'detectLanguage'],
    ['post', '/api/india/language/transform', 'transformLanguage'],
    ['get', '/api/india/messaging/status', 'getMessagingStatus'],
    ['post', '/api/india/messaging/send', 'sendMessage'],
    ['get', '/api/india/messaging/conversations', 'listConversations'],
    ['get', '/api/india/messaging/conversations/c1/messages', 'listConversationMessages'],
    ['get', '/api/india/today', 'getToday'],
    ['get', '/api/india/habits', 'listHabits'],
    ['post', '/api/india/habits', 'createHabit'],
    ['post', '/api/india/habits/h1/checkin', 'checkinHabit'],
    ['get', '/api/india/documents', 'listDocuments'],
    ['delete', '/api/india/documents/d1', 'deleteDocument'],
    ['post', '/api/india/documents/ocr', 'ocrDocument'],
    ['post', '/api/india/documents/d1/actions', 'documentAction'],
    ['get', '/api/india/trust/settings', 'getTrustSettings'],
    ['put', '/api/india/trust/settings', 'updateTrustSettings'],
    ['post', '/api/india/trust/redact', 'redactText'],
    ['get', '/api/india/trust/audit', 'listTrustAudit'],
    ['post', '/api/india/trust/citations/verify', 'verifyCitations'],
  ])('wires %s %s to %s', async (method, path, handlerName) => {
    const app = buildApp();
    const res = await request(app)[method](path).send({});
    expect(res.status).toBe(200);
    expect(res.body.handler).toBe(handlerName);
    expect(mockHandlers[handlerName]).toHaveBeenCalledTimes(1);
  });

  it('requires JWT auth on every non-webhook route', async () => {
    const app = buildApp();
    for (const [method, path] of [
      ['get', '/api/india/language/languages'],
      ['get', '/api/india/today'],
      ['post', '/api/india/documents/ocr'],
      ['get', '/api/india/trust/settings'],
      ['post', '/api/india/messaging/send'],
    ]) {
      const res = await request(app)[method](path).set('x-no-auth', '1').send({});
      expect(res.status).toBe(401);
    }
  });
});
