export class BrowserAgentError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'BrowserAgentError';
    this.code = code;
    this.status = status;
  }
}

export class BrowserValidationError extends BrowserAgentError {
  constructor(message: string) {
    super(message, 'invalid_request', 400);
    this.name = 'BrowserValidationError';
  }
}

export class BrowserPolicyError extends BrowserAgentError {
  constructor(message: string, code: string) {
    super(message, code, 403);
    this.name = 'BrowserPolicyError';
  }
}

export class BrowserRunNotFoundError extends BrowserAgentError {
  constructor(message = 'Browser run not found', code = 'run_not_found') {
    super(message, code, 404);
    this.name = 'BrowserRunNotFoundError';
  }
}

export class BrowserStepNotFoundError extends BrowserAgentError {
  constructor(message = 'Browser step not found') {
    super(message, 'step_not_found', 404);
    this.name = 'BrowserStepNotFoundError';
  }
}

export class BrowserRunStateError extends BrowserAgentError {
  constructor(message: string) {
    super(message, 'invalid_run_state', 409);
    this.name = 'BrowserRunStateError';
  }
}

export class BrowserTimeoutError extends BrowserAgentError {
  constructor(message = 'Browser action timed out') {
    super(message, 'timeout', 504);
    this.name = 'BrowserTimeoutError';
  }
}

export class BrowserUnavailableError extends BrowserAgentError {
  constructor(message: string) {
    super(message, 'browser_unavailable', 503);
    this.name = 'BrowserUnavailableError';
  }
}

export class BrowserAbortError extends BrowserAgentError {
  constructor(message = 'Browser action aborted') {
    super(message, 'aborted', 499);
    this.name = 'BrowserAbortError';
  }
}

export function isBrowserAbortError(error: unknown): boolean {
  return (
    error instanceof BrowserAbortError ||
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'BrowserAbortError'))
  );
}
