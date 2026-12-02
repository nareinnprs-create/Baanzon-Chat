/**
 * Wiring test: the service is inert by default, refuses to start on a bad key,
 * and records through the model methods once enabled.
 */
const mockRecordTelemetryEvents = jest.fn().mockResolvedValue(undefined);
const mockIsTelemetryOptedOut = jest.fn().mockResolvedValue(false);

jest.mock('~/models', () => ({
  recordTelemetryEvents: (...args) => mockRecordTelemetryEvents(...args),
  isTelemetryOptedOut: (...args) => mockIsTelemetryOptedOut(...args),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), error: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));

describe('Telemetry service wiring', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.TELEMETRY_ENABLED;
    delete process.env.TELEMETRY_KEY;
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  function load() {
    return require('~/server/services/Telemetry');
  }

  it('is inert unless TELEMETRY_ENABLED is true', async () => {
    const { getWriter, recordTelemetry, flushTelemetry } = load();

    recordTelemetry({ userId: 'u1', module: 'chat', action: 'send', outcome: 'success' });
    await flushTelemetry();

    expect(getWriter().enabled).toBe(false);
    expect(mockRecordTelemetryEvents).not.toHaveBeenCalled();
  });

  it('throws at boot when the key is missing or short', () => {
    process.env.TELEMETRY_ENABLED = 'true';
    process.env.TELEMETRY_KEY = 'too-short';
    expect(() => load().getWriter()).toThrow(/must decode to 32 bytes/);
  });

  it('records through the model methods once enabled', async () => {
    process.env.TELEMETRY_ENABLED = 'true';
    process.env.TELEMETRY_KEY = Buffer.alloc(32, 4).toString('hex');

    const { getWriter, recordTelemetry, flushTelemetry } = load();
    expect(getWriter().enabled).toBe(true);

    recordTelemetry({
      userId: 'u1',
      module: 'chat',
      action: 'send',
      outcome: 'success',
      content: { prompt: 'hello' },
    });
    await flushTelemetry();

    expect(mockRecordTelemetryEvents).toHaveBeenCalledTimes(1);
    const batch = mockRecordTelemetryEvents.mock.calls[0][0];
    expect(batch).toHaveLength(1);
    expect(JSON.stringify(batch[0])).not.toContain('hello');
    expect(mockIsTelemetryOptedOut).toHaveBeenCalledWith('u1');
  });

  it('skips a user who opted out', async () => {
    process.env.TELEMETRY_ENABLED = 'true';
    process.env.TELEMETRY_KEY = Buffer.alloc(32, 4).toString('hex');
    mockIsTelemetryOptedOut.mockResolvedValueOnce(true);

    const { recordTelemetry, flushTelemetry } = load();
    recordTelemetry({ userId: 'u1', module: 'chat', action: 'send', outcome: 'success' });
    await flushTelemetry();

    expect(mockRecordTelemetryEvents).not.toHaveBeenCalled();
  });
});
