import type { Response } from 'express';

export interface OpenAIErrorBody {
  error: {
    message: string;
    type: string;
    param: string | null;
    code: string | null;
  };
}

export function openAIError(
  message: string,
  type = 'invalid_request_error',
  code: string | null = null,
): OpenAIErrorBody {
  return { error: { message, type, param: null, code } };
}

export function sendOpenAIError(
  res: Response,
  status: number,
  message: string,
  type = 'invalid_request_error',
  code: string | null = null,
): Response {
  return res.status(status).json(openAIError(message, type, code));
}

export class PublicApiError extends Error {
  status: number;
  type: string;
  code: string | null;

  constructor(status: number, message: string, type = 'invalid_request_error', code?: string) {
    super(message);
    this.name = 'PublicApiError';
    this.status = status;
    this.type = type;
    this.code = code ?? null;
  }
}
