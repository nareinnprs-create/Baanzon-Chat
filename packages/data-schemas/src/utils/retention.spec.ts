import {
  activeExpirationFilter,
  buildRetentionVisibilityFilter,
  createFallbackRetentionDate,
  legacyPermanentExpirationFilter,
} from './retention';
import { DEFAULT_RETENTION_HOURS } from './tempChatRetention';

describe('retention filters', () => {
  it('builds active and legacy expiration filters', () => {
    expect(activeExpirationFilter()).toEqual({
      $or: [{ expiredAt: null }, { expiredAt: { $gt: expect.any(Date) } }],
    });
    expect(legacyPermanentExpirationFilter()).toEqual({ expiredAt: null });
  });

  it('builds the temporary-chat visibility filter', () => {
    expect(buildRetentionVisibilityFilter()).toEqual({
      $or: [
        { isTemporary: false, expiredAt: null },
        { isTemporary: false, expiredAt: { $gt: expect.any(Date) } },
        { isTemporary: null, expiredAt: null },
      ],
    });
  });

  it('computes the fallback retention date from the supplied clock', () => {
    const now = Date.UTC(2026, 0, 1);
    expect(createFallbackRetentionDate(now).getTime()).toBe(
      now + DEFAULT_RETENTION_HOURS * 60 * 60 * 1000,
    );
    expect(createFallbackRetentionDate().getTime()).toBeGreaterThan(now);
  });
});
