const express = require('express');
const request = require('supertest');

const middlewareCalls = [];
const mockConfigMiddleware = jest.fn((req, _res, next) => {
  middlewareCalls.push('config');
  req.config = { enterprise: { scim: { enabled: true, defaultRole: 'USER' } } };
  next();
});
const mockScimAuth = jest.fn((req, _res, next) => {
  middlewareCalls.push('scimAuth');
  req.scimTenantId = 'tenant-a';
  next();
});
const handlerNames = [
  'serviceProviderConfig',
  'listUsers',
  'getUser',
  'createUser',
  'patchUser',
  'replaceUser',
  'deleteUser',
  'listGroups',
  'getGroup',
  'createGroup',
  'patchGroup',
  'deleteGroup',
];
const mockHandlers = Object.fromEntries(
  handlerNames.map((name) => [
    name,
    jest.fn((req, res) => res.status(200).json({ handler: name, id: req.params?.id ?? null })),
  ]),
);
const mockDb = {
  findScimTokenByHash: jest.fn(),
  touchScimToken: jest.fn(),
  scimListUsers: jest.fn(),
  scimGetUser: jest.fn(),
  scimCreateUser: jest.fn(),
  scimUpdateUser: jest.fn(),
  scimDeleteUser: jest.fn(),
  scimListGroups: jest.fn(),
  scimGetGroup: jest.fn(),
  scimCreateGroup: jest.fn(),
  scimUpdateGroup: jest.fn(),
  scimDeleteGroup: jest.fn(),
  scimResolveGroupMembers: jest.fn(),
  recordAuditEntry: jest.fn(),
};

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  createScimAuthMiddleware: jest.fn(() => mockScimAuth),
  createScimHandlers: jest.fn(() => mockHandlers),
}));

jest.mock('~/server/middleware', () => ({
  configMiddleware: mockConfigMiddleware,
}));

jest.mock('~/models', () => mockDb);

function createApp() {
  const router = require('./enterprise');
  const app = express();
  app.use(express.json());
  app.use('/api/enterprise', router);
  return { app, router };
}

describe('enterprise SCIM routes', () => {
  beforeEach(() => {
    middlewareCalls.length = 0;
    Object.values(mockHandlers).forEach((handler) => handler.mockClear());
  });

  it('mounts SCIM v2 under /api/enterprise/scim/v2 with config and bearer auth', async () => {
    const { app, router } = createApp();
    const api = require('@librechat/api');
    expect(api.createScimAuthMiddleware).toHaveBeenCalledWith(
      expect.objectContaining({
        findScimTokenByHash: mockDb.findScimTokenByHash,
        touchScimToken: mockDb.touchScimToken,
      }),
    );
    expect(api.createScimHandlers).toHaveBeenCalledWith(
      expect.objectContaining({
        listUsers: mockDb.scimListUsers,
        createUser: mockDb.scimCreateUser,
        createGroup: mockDb.scimCreateGroup,
        resolveGroupMembers: mockDb.scimResolveGroupMembers,
      }),
    );
    const response = await request(app).get('/api/enterprise/scim/v2/Users').expect(200);
    expect(response.body).toEqual({ handler: 'listUsers', id: null });
    expect(middlewareCalls).toEqual(['config', 'scimAuth']);
    expect(router.scimRouter).toBeDefined();
  });

  it.each([
    ['post', '/api/enterprise/scim/v2/Users', 'createUser'],
    ['get', '/api/enterprise/scim/v2/ServiceProviderConfig', 'serviceProviderConfig'],
    ['get', '/api/enterprise/scim/v2/Users/u1', 'getUser'],
    ['patch', '/api/enterprise/scim/v2/Users/u1', 'patchUser'],
    ['put', '/api/enterprise/scim/v2/Users/u1', 'replaceUser'],
    ['delete', '/api/enterprise/scim/v2/Users/u1', 'deleteUser'],
    ['get', '/api/enterprise/scim/v2/Groups', 'listGroups'],
    ['post', '/api/enterprise/scim/v2/Groups', 'createGroup'],
    ['get', '/api/enterprise/scim/v2/Groups/g1', 'getGroup'],
    ['patch', '/api/enterprise/scim/v2/Groups/g1', 'patchGroup'],
    ['delete', '/api/enterprise/scim/v2/Groups/g1', 'deleteGroup'],
  ])('delegates %s %s to %s', async (method, path, handler) => {
    const { app } = createApp();
    const response = await request(app)[method](path).expect(200);
    expect(response.body.handler).toBe(handler);
    expect(mockHandlers[handler]).toHaveBeenCalledTimes(1);
  });
});
