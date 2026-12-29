import {
  MEMORY_PREFERENCES_KIND,
  isTemporaryChatRequest,
  readMemoryPreferences,
  shouldExcludeTemporaryChatMemories,
} from './temporary';

describe('temporary-chat memory exclusion', () => {
  it('reads the temporary flag from retention, conversation, body and query in that order', () => {
    expect(isTemporaryChatRequest(null)).toBe(false);
    expect(isTemporaryChatRequest({ body: {} })).toBe(false);
    expect(isTemporaryChatRequest({ body: { isTemporary: true } })).toBe(true);
    expect(isTemporaryChatRequest({ body: { temporary: '1' } })).toBe(true);
    expect(isTemporaryChatRequest({ query: { temporary: 'true' } })).toBe(true);
    expect(isTemporaryChatRequest({ resolvedConversation: { isTemporary: true } })).toBe(true);
    expect(
      isTemporaryChatRequest({
        _agentEventBindingRetention: { isTemporary: false },
        resolvedConversation: { isTemporary: true },
      }),
    ).toBe(false);
  });

  it('fails closed to excluding temporary chats when the lookup is missing or throws', async () => {
    await expect(readMemoryPreferences('user-1')).resolves.toEqual({
      excludeTemporaryChats: true,
    });
    await expect(
      readMemoryPreferences('user-1', async () => {
        throw new Error('db unavailable');
      }),
    ).resolves.toEqual({ excludeTemporaryChats: true });
    await expect(
      shouldExcludeTemporaryChatMemories({
        req: { body: { isTemporary: true } },
        userId: 'user-1',
      }),
    ).resolves.toBe(true);
  });

  it('honors an explicit false preference and reads the latest memory_preferences row', async () => {
    const list = jest.fn(async () => [{ id: 'p1', data: { excludeTemporaryChats: false } }]);
    await expect(
      shouldExcludeTemporaryChatMemories({
        req: { body: { isTemporary: true } },
        userId: 'user-1',
        listIndiaRecords: list,
      }),
    ).resolves.toBe(false);
    expect(list).toHaveBeenCalledWith('user-1', MEMORY_PREFERENCES_KIND, {
      limit: 1,
      sort: 'desc',
    });
    await expect(
      shouldExcludeTemporaryChatMemories({
        req: { body: { isTemporary: true } },
        userId: 'user-1',
        listIndiaRecords: async () => [{ id: 'p1', data: { excludeTemporaryChats: true } }],
      }),
    ).resolves.toBe(true);
  });

  it('does not touch preferences for non-temporary chats', async () => {
    const list = jest.fn();
    await expect(
      shouldExcludeTemporaryChatMemories({
        req: { body: { isTemporary: false } },
        userId: 'user-1',
        listIndiaRecords: list,
      }),
    ).resolves.toBe(false);
    expect(list).not.toHaveBeenCalled();
  });
});
