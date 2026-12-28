const mockAxiosGet = jest.fn();

jest.mock('axios', () => ({ get: mockAxiosGet }));
jest.mock('@librechat/api', () => ({
  logAxiosError: ({ message, error }) => `${message} ${error?.message ?? 'unknown'}`,
}));
jest.mock('librechat-data-provider', () => ({
  EModelEndpoint: { azureOpenAI: 'azureOpenAI' },
}));

const { retrieveRun, isRetryableError } = require('./methods');

const baseArgs = {
  thread_id: 'thread-1',
  run_id: 'run-1',
  timeout: 5000,
  retryDelayMs: 0,
  openai: {
    apiKey: 'sk-test',
    baseURL: 'https://api.example.test/v1',
    req: { config: { endpoints: {} } },
  },
};

describe('retrieveRun maxRetries', () => {
  beforeEach(() => {
    mockAxiosGet.mockReset();
  });

  it('returns data on the first successful attempt', async () => {
    mockAxiosGet.mockResolvedValueOnce({ data: { id: 'run-1', status: 'completed' } });
    await expect(retrieveRun({ ...baseArgs, maxRetries: 2 })).resolves.toMatchObject({
      id: 'run-1',
    });
    expect(mockAxiosGet).toHaveBeenCalledTimes(1);
  });

  it('retries transient failures up to maxRetries and then succeeds', async () => {
    const networkError = new Error('socket hang up');
    const serverError = Object.assign(new Error('unavailable'), { response: { status: 503 } });
    mockAxiosGet
      .mockRejectedValueOnce(networkError)
      .mockRejectedValueOnce(serverError)
      .mockResolvedValueOnce({ data: { id: 'run-1', status: 'completed' } });

    await expect(retrieveRun({ ...baseArgs, maxRetries: 2 })).resolves.toMatchObject({
      status: 'completed',
    });
    expect(mockAxiosGet).toHaveBeenCalledTimes(3);
  });

  it('stops after maxRetries attempts and throws the logged error', async () => {
    mockAxiosGet.mockRejectedValue(new Error('timeout'));
    await expect(retrieveRun({ ...baseArgs, maxRetries: 2 })).rejects.toThrow(
      /Failed to retrieve run data: timeout/,
    );
    expect(mockAxiosGet).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-retryable 4xx errors', async () => {
    const notFound = Object.assign(new Error('not found'), { response: { status: 404 } });
    mockAxiosGet.mockRejectedValue(notFound);
    await expect(retrieveRun({ ...baseArgs, maxRetries: 3 })).rejects.toThrow(
      /Failed to retrieve run data/,
    );
    expect(mockAxiosGet).toHaveBeenCalledTimes(1);
  });

  it('defaults to no retries when maxRetries is omitted or invalid', async () => {
    mockAxiosGet.mockRejectedValue(new Error('boom'));
    await expect(retrieveRun({ ...baseArgs })).rejects.toThrow(/Failed to retrieve run data/);
    expect(mockAxiosGet).toHaveBeenCalledTimes(1);
    mockAxiosGet.mockReset();
    mockAxiosGet.mockRejectedValue(new Error('boom'));
    await expect(retrieveRun({ ...baseArgs, maxRetries: -1 })).rejects.toThrow(
      /Failed to retrieve run data/,
    );
    expect(mockAxiosGet).toHaveBeenCalledTimes(1);
  });

  it('classifies retryable errors', () => {
    expect(isRetryableError(new Error('network'))).toBe(true);
    expect(isRetryableError({ response: { status: 429 } })).toBe(true);
    expect(isRetryableError({ response: { status: 500 } })).toBe(true);
    expect(isRetryableError({ response: { status: 400 } })).toBe(false);
  });
});
