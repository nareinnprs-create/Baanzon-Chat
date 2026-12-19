jest.mock('~/models', () => ({
  createWorkflow: jest.fn(),
  getWorkflowRun: jest.fn(),
  listWorkflows: jest.fn(),
  getWorkflow: jest.fn(),
}));

jest.mock('./engine', () => ({
  startDetachedRun: jest.fn(),
  pauseDetachedRun: jest.fn(),
  resumeDetachedRun: jest.fn(),
  cancelDetachedRun: jest.fn(),
  newRunId: jest.fn(),
}));

const { pauseDetachedRun, resumeDetachedRun } = require('./engine');
const { handlers } = require('./handlers');

function mockRes() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe('workflow pause/resume handlers', () => {
  const userId = '507f1f77bcf86cd799439011';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires authentication', async () => {
    const res = mockRes();
    await handlers.pauseRun({ params: { runId: 'run-1' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('pauses an active run and 404s when none is active', async () => {
    pauseDetachedRun.mockReturnValueOnce(true);
    const ok = mockRes();
    await handlers.pauseRun({ user: { _id: userId }, params: { runId: 'run-1' } }, ok);
    expect(pauseDetachedRun).toHaveBeenCalledWith(userId, 'run-1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ paused: true });

    pauseDetachedRun.mockReturnValueOnce(false);
    const missing = mockRes();
    await handlers.pauseRun({ user: { _id: userId }, params: { runId: 'run-2' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
  });

  it('resumes a paused run and 404s when none is active', async () => {
    resumeDetachedRun.mockReturnValueOnce(true);
    const ok = mockRes();
    await handlers.resumeRun({ user: { _id: userId }, params: { runId: 'run-1' } }, ok);
    expect(resumeDetachedRun).toHaveBeenCalledWith(userId, 'run-1');
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ resumed: true });

    resumeDetachedRun.mockReturnValueOnce(false);
    const missing = mockRes();
    await handlers.resumeRun({ user: { _id: userId }, params: { runId: 'run-2' } }, missing);
    expect(missing.status).toHaveBeenCalledWith(404);
  });
});
