import {
  INITIAL_RECONNECT_DELAY_MS,
  MAX_RECONNECT_DELAY_MS,
  computeReconnectDelay,
  parseCollabStreamEvent,
  parseReadyEvent,
} from '../stream';

describe('computeReconnectDelay', () => {
  it('backs off exponentially and caps at the maximum delay', () => {
    expect(computeReconnectDelay(0)).toBe(INITIAL_RECONNECT_DELAY_MS);
    expect(computeReconnectDelay(1)).toBe(2000);
    expect(computeReconnectDelay(2)).toBe(4000);
    expect(computeReconnectDelay(3)).toBe(8000);
    expect(computeReconnectDelay(4)).toBe(MAX_RECONNECT_DELAY_MS);
    expect(computeReconnectDelay(10)).toBe(MAX_RECONNECT_DELAY_MS);
    expect(computeReconnectDelay(-3)).toBe(INITIAL_RECONNECT_DELAY_MS);
  });
});

describe('parseCollabStreamEvent', () => {
  it('parses a valid sequenced event', () => {
    const event = parseCollabStreamEvent(
      JSON.stringify({
        seq: 4,
        roomId: 'room-1',
        type: 'comment.created',
        actor: 'user-1',
        payload: { commentId: 'c1' },
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    );
    expect(event).toEqual({
      seq: 4,
      roomId: 'room-1',
      type: 'comment.created',
      actor: 'user-1',
      payload: { commentId: 'c1' },
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('accepts ephemeral events without a sequence and defaults payload/createdAt', () => {
    const event = parseCollabStreamEvent({
      seq: null,
      roomId: 'room-1',
      type: 'presence.updated',
      actor: 'user-2',
    });
    expect(event).toMatchObject({
      seq: null,
      roomId: 'room-1',
      type: 'presence.updated',
      actor: 'user-2',
      payload: {},
    });
    expect(typeof event?.createdAt).toBe('string');
  });

  it('rejects malformed payloads', () => {
    expect(parseCollabStreamEvent('not json')).toBeNull();
    expect(parseCollabStreamEvent({ roomId: 'room-1', type: 'activity' })).toBeNull();
    expect(
      parseCollabStreamEvent({ seq: '1', roomId: 'room-1', type: 'activity', actor: 'u' }),
    ).toBeNull();
  });
});

describe('parseReadyEvent', () => {
  it('reads roomId and lastSeq', () => {
    expect(parseReadyEvent('{"roomId":"room-1","lastSeq":3}')).toEqual({
      roomId: 'room-1',
      lastSeq: 3,
    });
    expect(parseReadyEvent('{"roomId":"room-1"}')).toBeNull();
    expect(parseReadyEvent('bad')).toBeNull();
  });
});
