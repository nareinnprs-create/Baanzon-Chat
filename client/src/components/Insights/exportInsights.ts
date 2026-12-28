import type { TInsightsResponse, TInsightsUser } from 'librechat-data-provider';

export type InsightsUserRow = TInsightsUser & {
  firstSeen?: string;
  lastSeen?: string;
};

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Merge top users with churned-user first/last seen data for a per-user CSV export. */
export function mergeInsightsUsers(data: TInsightsResponse): InsightsUserRow[] {
  const rows = new Map<string, InsightsUserRow>();
  for (const user of data.topUsers ?? []) {
    rows.set(user.userId, { ...user });
  }
  for (const churned of data.churnedUsers ?? []) {
    const existing = rows.get(churned.userId);
    rows.set(churned.userId, {
      ...(existing ?? {
        userId: churned.userId,
        name: churned.name,
        email: churned.email,
        conversations: churned.conversations,
        messages: churned.messages,
      }),
      ...(existing && existing.messages >= churned.messages
        ? {}
        : { conversations: churned.conversations, messages: churned.messages }),
      firstSeen: churned.firstSeen,
      lastSeen: churned.lastSeen,
    });
  }
  return [...rows.values()].sort(
    (a, b) => b.messages - a.messages || b.conversations - a.conversations,
  );
}

/** Per-user breakdown as RFC-4180 CSV. */
export function buildInsightsUsersCsv(data: TInsightsResponse): string {
  const header = ['userId', 'name', 'email', 'conversations', 'messages', 'firstSeen', 'lastSeen'];
  const lines = [header.join(',')];
  for (const row of mergeInsightsUsers(data)) {
    lines.push(
      [
        row.userId,
        row.name,
        row.email,
        row.conversations,
        row.messages,
        row.firstSeen ?? '',
        row.lastSeen ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Trigger a browser download for a CSV string. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
