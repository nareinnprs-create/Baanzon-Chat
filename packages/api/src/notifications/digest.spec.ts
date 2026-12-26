import { buildNotificationDigest, getDigestLocaleStrings, normalizeDigestLocale } from './digest';

describe('buildNotificationDigest', () => {
  it('returns null when there is nothing unread', () => {
    expect(buildNotificationDigest([])).toBeNull();
    expect(
      buildNotificationDigest([{ id: 'n-1', type: 'system', title: 'Already read', read: true }]),
    ).toBeNull();
  });

  it('groups unread rows by type, freshest first, deterministically', () => {
    const digest = buildNotificationDigest([
      {
        id: 'n-1',
        type: 'mention',
        title: 'You were mentioned',
        link: '/c/1',
        createdAt: '2026-12-26T08:00:00.000Z',
      },
      {
        id: 'n-2',
        type: 'agent_run',
        title: 'Run finished',
        createdAt: '2026-12-26T10:00:00.000Z',
      },
      {
        id: 'n-3',
        type: 'agent_run',
        title: 'Run failed',
        createdAt: '2026-12-26T09:00:00.000Z',
      },
      { id: 'n-4', type: 'system', title: 'Read already', read: true },
    ]);

    expect(digest).not.toBeNull();
    expect(digest?.total).toBe(3);
    expect(digest?.countsByType).toEqual({ agent_run: 2, mention: 1 });
    expect(digest?.items.map((item) => item.id)).toEqual(['n-2', 'n-3', 'n-1']);
    expect(digest?.items[2]).toEqual({
      id: 'n-1',
      type: 'mention',
      title: 'You were mentioned',
      link: '/c/1',
      createdAt: '2026-12-26T08:00:00.000Z',
    });
    expect(digest?.title).toBe('You have 3 unread notifications');
    expect(digest?.body).toBe(
      [
        '2 agent_run, 1 mention',
        '- [agent_run] Run finished',
        '- [agent_run] Run failed',
        '- [mention] You were mentioned',
      ].join('\n'),
    );
  });

  it('uses singular title for one item and caps items/body length', () => {
    const single = buildNotificationDigest([{ id: 'n-1', type: 'share', title: 'Shared' }]);
    expect(single?.title).toBe('You have 1 unread notification');

    const rows = Array.from({ length: 5 }, (_, index) => ({
      id: `n-${index}`,
      type: 'system',
      title: `Item ${index}`,
    }));
    const many = buildNotificationDigest(rows, { maxItems: 2, maxBodyLength: 400 });
    expect(many?.total).toBe(5);
    expect(many?.items).toHaveLength(2);
    expect(many?.body).toContain('... and 3 more');

    const truncated = buildNotificationDigest(rows, { maxItems: 5, maxBodyLength: 40 });
    expect(truncated?.body.length).toBeLessThanOrEqual(40);
    expect(truncated?.body.endsWith('…')).toBe(true);
  });
});

describe('digest localization', () => {
  it('localizes title and overflow copy by locale with English fallback', () => {
    const one = buildNotificationDigest([{ id: 'n-1', type: 'system', title: 'Reminder' }], {
      locale: 'hi',
    });
    expect(one?.locale).toBe('hi');
    expect(one?.title).toBe('आपकी 1 अपठित सूचना है');
    expect(one?.body).toContain('Reminder');

    const many = buildNotificationDigest(
      Array.from({ length: 3 }, (_, index) => ({
        id: `n-${index}`,
        type: 'system',
        title: `Item ${index}`,
      })),
      { locale: 'hi-IN', maxItems: 1 },
    );
    expect(many?.locale).toBe('hi');
    expect(many?.title).toBe('आपके पास 3 अपठित सूचनाएँ हैं');
    expect(many?.body).toContain('... और 2 अन्य');

    const pt = buildNotificationDigest([{ id: 'n-1', type: 'share', title: 'Shared' }], {
      locale: 'pt-BR',
    });
    expect(pt?.locale).toBe('pt');
    expect(pt?.title).toBe('Você tem 1 notificação não lida');

    const fallback = buildNotificationDigest([{ id: 'n-1', type: 'share', title: 'Shared' }], {
      locale: 'xx-unknown',
    });
    expect(fallback?.locale).toBe('en');
    expect(fallback?.title).toBe('You have 1 unread notification');
  });

  it('normalizes locale aliases and exposes email template strings', () => {
    expect(normalizeDigestLocale('zh-Hans')).toBe('zh-hans');
    expect(normalizeDigestLocale('zh-CN')).toBe('zh-hans');
    expect(normalizeDigestLocale('pt_BR')).toBe('pt');
    expect(normalizeDigestLocale(null)).toBe('en');
    expect(getDigestLocaleStrings('hi')).toMatchObject({
      locale: 'hi',
      greeting: 'नमस्ते',
      footer: '- Baanzon Chat',
    });
    expect(getDigestLocaleStrings('nope').locale).toBe('en');
  });
});
