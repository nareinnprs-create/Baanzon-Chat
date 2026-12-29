const express = require('express');
const request = require('supertest');

const mockListScheduleRuns = jest.fn((req, res) =>
  res.status(200).json({ runs: [{ id: 'run-1', scheduleId: 'sched-1', status: 'success' }] }),
);
const mockGetSchedule = jest.fn((req, res) => res.status(200).json({ id: req.params.id }));
const mockCheckAccess = jest.fn((req, res, next) => next());

jest.mock('@librechat/api', () => ({
  isEnabled: jest.fn(() => false),
  SCHEDULE_FILE_HOLD: { renewMs: 1, maxLifetimeMs: 1 },
  generateCheckAccess: jest.fn(() => mockCheckAccess),
  createSchedulesHandlers: jest.fn(() => ({
    listSchedules: jest.fn((req, res) => res.status(200).json({ schedules: [] })),
    getSchedule: mockGetSchedule,
    createSchedule: jest.fn(),
    updateSchedule: jest.fn(),
    deleteSchedule: jest.fn(),
    runScheduleNow: jest.fn(),
    listScheduleRuns: mockListScheduleRuns,
  })),
}));
jest.mock('librechat-data-provider', () => ({
  Permissions: { USE: 'USE', CREATE: 'CREATE' },
  PermissionTypes: { SCHEDULES: 'SCHEDULES' },
}));
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    req.user = { id: 'user-1', role: 'USER' };
    next();
  },
  configMiddleware: (req, res, next) => next(),
  messageIpLimiter: (req, res, next) => next(),
}));
jest.mock('~/server/services/Schedules', () => ({
  getLimits: jest.fn(),
  fireScheduleNow: jest.fn(),
  deleteScheduleForOwner: jest.fn(),
  isUserDeleting: jest.fn(),
}));
jest.mock('~/server/services/Schedules/access', () => ({
  resolveAgentFireAccess: jest.fn(),
}));
jest.mock('~/models', () => ({ getRoleByName: jest.fn() }));

const schedulesRouter = require('../schedules');

describe('schedules run history route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes GET /api/schedules/runs to listScheduleRuns instead of :id', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/schedules', schedulesRouter);
    const response = await request(app).get('/api/schedules/runs?limit=5').expect(200);
    expect(response.body).toEqual({
      runs: [{ id: 'run-1', scheduleId: 'sched-1', status: 'success' }],
    });
    expect(mockCheckAccess).toHaveBeenCalled();
    expect(mockListScheduleRuns).toHaveBeenCalledTimes(1);
    expect(mockGetSchedule).not.toHaveBeenCalled();
  });
});
