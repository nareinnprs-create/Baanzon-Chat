jest.mock('~/server/utils/sendEmail', () => jest.fn());

const { isAcademicEmail, detectMime, MAX_BYTES } = require('./student');

describe('student verification helpers', () => {
  it.each(['name@college.ac.in', 'name@iitb.ac.in', 'name@university.edu', 'name@dept.du.ac.in'])(
    'accepts the academic address %s',
    (email) => {
      expect(isAcademicEmail(email)).toBe(true);
    },
  );

  it.each(['name@gmail.com', 'name@college.com', 'name@ac.in.evil.com', 'nope', '@ac.in'])(
    'rejects %s',
    (email) => {
      expect(isAcademicEmail(email)).toBe(false);
    },
  );

  it('honours the extra-domain allowlist', () => {
    process.env.STUDENT_EMAIL_DOMAINS = 'mitsgwalior.in';
    expect(isAcademicEmail('name@mitsgwalior.in')).toBe(true);
    delete process.env.STUDENT_EMAIL_DOMAINS;
  });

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
