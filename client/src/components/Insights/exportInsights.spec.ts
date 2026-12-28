import type { TInsightsResponse } from 'librechat-data-provider';
import { buildInsightsUsersCsv, downloadCsv, mergeInsightsUsers } from './exportInsights';

const data = {
  agents: [],
  summary: { totalUsers: 2, totalConversations: 3, totalMessages: 5, totalTokens: 100 },
  daily: [],
  topUsers: [
    {
      userId: 'u1',
      name: 'Ada, "Lovelace"',
      email: 'ada@example.com',
      conversations: 2,
      messages: 4,
    },
    { userId: 'u2', name: 'Grace', email: 'grace@example.com', conversations: 1, messages: 1 },
  ],
  churnedUsers: [
    {
      userId: 'u2',
      name: 'Grace',
      email: 'grace@example.com',
      conversations: 1,
      messages: 3,
      firstSeen: '2026-01-01T00:00:00.000Z',
      lastSeen: '2026-01-02T00:00:00.000Z',
    },
  ],
  latest: { conversations: [], page: 1, pageSize: 10, pages: 0 },
} as unknown as TInsightsResponse;

describe('insights export', () => {
  it('merges top and churned users keeping the higher message count and seen dates', () => {
    const rows = mergeInsightsUsers(data);
    expect(rows).toHaveLength(2);
    const grace = rows.find((row) => row.userId === 'u2');
    expect(grace).toMatchObject({
      messages: 3,
      firstSeen: '2026-01-01T00:00:00.000Z',
      lastSeen: '2026-01-02T00:00:00.000Z',
    });
    expect(rows[0].userId).toBe('u1');
  });

  it('escapes commas and quotes in CSV output', () => {
    const csv = buildInsightsUsersCsv(data);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('userId,name,email,conversations,messages,firstSeen,lastSeen');
    expect(lines[1]).toContain('"Ada, ""Lovelace"""');
    expect(lines.find((line) => line.startsWith('u2'))).toContain('2026-01-01T00:00:00.000Z');
  });

  it('downloads a CSV blob through a temporary anchor', () => {
    const createObjectURL = jest.fn(() => 'blob:insights');
    const revokeObjectURL = jest.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadCsv('users.csv', 'a,b\r\n1,2\r\n');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:insights');
    click.mockRestore();
  });
});
