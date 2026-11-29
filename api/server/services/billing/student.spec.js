jest.mock('~/server/utils/sendEmail', () => jest.fn());

const { isAcademicEmail, detectMime, MAX_BYTES } = require('./student');

describe('student verification helpers', () => {
  it.each(['name@college.ac.in', 'name@gmail.com', 'name@outlook.com', 'name@dept.du.ac.in'])(
    'accepts the address %s',
    (email) => {
      expect(isAcademicEmail(email)).toBe(true);
    },
  );

  it.each(['nope', '@ac.in', 'name@', 'name@@college.com', 'name@college'])(
    'rejects %s',
    (email) => {
      expect(isAcademicEmail(email)).toBe(false);
    },
  );

  it('sniffs JPEG, PNG and PDF magic bytes', () => {
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe(
      'image/png',
    );
    expect(detectMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(detectMime(Buffer.from('hello world'))).toBeNull();
  });

  it('caps the upload at 5 MB', () => {
    expect(MAX_BYTES).toBe(5 * 1024 * 1024);
  });
});
