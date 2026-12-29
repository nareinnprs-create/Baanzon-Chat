import { decodeCursor, encodeCursor } from './cursor';

const ID = '507f1f77bcf86cd799439011';

describe('cursor encoding', () => {
  it('round-trips createdAt and an ObjectId', () => {
    const createdAt = new Date('2026-12-27T10:00:00.000Z');
    const cursor = encodeCursor(createdAt, ID);
    expect(cursor).toEqual(expect.any(String));
    expect(decodeCursor(cursor)).toEqual({ createdAt, id: ID });
  });

  it('accepts ISO strings and object-id-like values', () => {
    const cursor = encodeCursor('2026-12-27T10:00:00.000Z', { toString: () => ID });
    expect(decodeCursor(cursor)).toEqual({
      createdAt: new Date('2026-12-27T10:00:00.000Z'),
      id: ID,
    });
  });

  it('returns null for missing or invalid input', () => {
    expect(encodeCursor(undefined, ID)).toBeNull();
    expect(encodeCursor(new Date('invalid'), ID)).toBeNull();
    expect(encodeCursor(new Date(), null)).toBeNull();
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('not-a-cursor')).toBeNull();
    expect(
      decodeCursor(
        Buffer.from(JSON.stringify({ createdAt: '2026-01-01', id: 'nope' })).toString('base64url'),
      ),
    ).toBeNull();
    expect(
      decodeCursor(Buffer.from(JSON.stringify({ createdAt: 123, id: ID })).toString('base64url')),
    ).toBeNull();
    expect(
      decodeCursor(
        Buffer.from(JSON.stringify({ createdAt: 'not-a-date', id: ID })).toString('base64url'),
      ),
    ).toBeNull();
  });
});
