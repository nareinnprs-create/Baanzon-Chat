import { ConnectorError } from './types';

export type ConnectorParams = Record<string, unknown>;

const MAX_STRING_PARAM_LENGTH = 2000;

export function readStringParam(
  params: ConnectorParams,
  key: string,
  options: { required?: boolean; maxLength?: number } = {},
): string | undefined {
  const raw = params[key];
  if (raw === undefined || raw === null) {
    if (options.required) {
      throw new ConnectorError('invalid_params', `Missing required parameter: ${key}`, 400);
    }
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new ConnectorError('invalid_params', `Parameter "${key}" must be a string`, 400);
  }
  const value = raw.trim();
  if (value.length === 0) {
    if (options.required) {
      throw new ConnectorError('invalid_params', `Parameter "${key}" cannot be empty`, 400);
    }
    return undefined;
  }
  const maxLength = options.maxLength ?? MAX_STRING_PARAM_LENGTH;
  if (value.length > maxLength) {
    throw new ConnectorError(
      'invalid_params',
      `Parameter "${key}" must be at most ${maxLength} characters`,
      400,
    );
  }
  return value;
}

export function readIntParam(
  params: ConnectorParams,
  key: string,
  options: { defaultValue: number; min: number; max: number },
): number {
  const raw = params[key];
  if (raw === undefined || raw === null || raw === '') {
    return options.defaultValue;
  }
  let numeric = Number.NaN;
  if (typeof raw === 'number') {
    numeric = raw;
  } else if (typeof raw === 'string' && raw.trim() !== '') {
    numeric = Number(raw);
  }
  if (!Number.isFinite(numeric) || !Number.isInteger(numeric)) {
    throw new ConnectorError('invalid_params', `Parameter "${key}" must be an integer`, 400);
  }
  if (numeric < options.min || numeric > options.max) {
    throw new ConnectorError(
      'invalid_params',
      `Parameter "${key}" must be between ${options.min} and ${options.max}`,
      400,
    );
  }
  return numeric;
}

export function readEnumParam<T extends string>(
  params: ConnectorParams,
  key: string,
  values: readonly T[],
  defaultValue: T,
): T {
  const raw = params[key];
  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }
  if (typeof raw !== 'string' || !values.includes(raw as T)) {
    throw new ConnectorError(
      'invalid_params',
      `Parameter "${key}" must be one of: ${values.join(', ')}`,
      400,
    );
  }
  return raw as T;
}

export function truncateText(
  text: string,
  maxLength = 50_000,
): { content: string; truncated: boolean } {
  if (text.length <= maxLength) {
    return { content: text, truncated: false };
  }
  return { content: text.slice(0, maxLength), truncated: true };
}
