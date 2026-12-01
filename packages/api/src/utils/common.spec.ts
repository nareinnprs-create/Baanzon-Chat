/* eslint-disable @typescript-eslint/ban-ts-comment */
import { isEnabled, isPreviewMode } from './common';

describe('isEnabled', () => {
  test('should return true when input is "true"', () => {
    expect(isEnabled('true')).toBe(true);
  });

  test('should return true when input is "TRUE"', () => {
    expect(isEnabled('TRUE')).toBe(true);
  });

  test('should return true when input is true', () => {
    expect(isEnabled(true)).toBe(true);
  });

  test('should return false when input is "false"', () => {
    expect(isEnabled('false')).toBe(false);
  });

  test('should return false when input is false', () => {
    expect(isEnabled(false)).toBe(false);
  });

  test('should return false when input is null', () => {
    expect(isEnabled(null)).toBe(false);
  });

  test('should return false when input is undefined', () => {
    expect(isEnabled()).toBe(false);
  });

  test('should return false when input is an empty string', () => {
    expect(isEnabled('')).toBe(false);
  });

  test('should return false when input is a whitespace string', () => {
    expect(isEnabled('   ')).toBe(false);
  });

  test('should return false when input is a number', () => {
    // @ts-expect-error
    expect(isEnabled(123)).toBe(false);
  });

  test('should return false when input is an object', () => {
    // @ts-expect-error
    expect(isEnabled({})).toBe(false);
  });

  test('should return false when input is an array', () => {
    // @ts-expect-error
    expect(isEnabled([])).toBe(false);
  });
});

describe('isPreviewMode', () => {
  const original = process.env.PREVIEW;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.PREVIEW;
    } else {
      process.env.PREVIEW = original;
    }
  });

  test('is true only for PREVIEW=true', () => {
    process.env.PREVIEW = 'true';
    expect(isPreviewMode()).toBe(true);

    process.env.PREVIEW = 'false';
    expect(isPreviewMode()).toBe(false);

    delete process.env.PREVIEW;
    expect(isPreviewMode()).toBe(false);
  });
});
