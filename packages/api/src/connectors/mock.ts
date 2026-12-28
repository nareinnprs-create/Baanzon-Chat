import type { ConnectorProviderId } from './types';
import type { ConnectorParams } from './params';
import { readEnumParam, readIntParam, readStringParam, truncateText } from './params';
import { ConnectorError } from './types';

const MOCK_NOW = '2026-01-15T09:30:00.000Z';

export function executeMockConnectorOperation(
  provider: ConnectorProviderId,
  operation: string,
  params: ConnectorParams,
): unknown {
  switch (provider) {
    case 'google-drive':
      if (operation === 'search_files') {
        const query = readStringParam(params, 'query') ?? '';
        const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
        const files = [
          {
            id: 'mock-drive-file-1',
            name: 'Q4 Planning Notes.docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            modifiedTime: MOCK_NOW,
            webViewLink: 'https://docs.google.com/document/d/mock-drive-file-1',
            size: '48213',
            owners: ['demo@example.com'],
          },
          {
            id: 'mock-drive-file-2',
            name: 'Product Roadmap.pdf',
            mimeType: 'application/pdf',
            modifiedTime: '2026-01-12T14:10:00.000Z',
            webViewLink: 'https://drive.google.com/file/d/mock-drive-file-2',
            size: '182934',
            owners: ['demo@example.com'],
          },
          {
            id: 'mock-drive-file-3',
            name: 'Customer Feedback.csv',
            mimeType: 'text/csv',
            modifiedTime: '2026-01-09T08:00:00.000Z',
            webViewLink: 'https://drive.google.com/file/d/mock-drive-file-3',
            size: '12044',
            owners: ['demo@example.com'],
          },
        ].filter((file) => !query || file.name.toLowerCase().includes(query.toLowerCase()));
        return { files: files.slice(0, limit), nextPageToken: null, demo: true };
      }
      if (operation === 'read_file') {
        const fileId = readStringParam(params, 'fileId', { required: true })!;
        return {
          id: fileId,
          name: 'Q4 Planning Notes.docx',
          mimeType: 'text/plain',
          modifiedTime: MOCK_NOW,
          webViewLink: `https://drive.google.com/file/d/${fileId}`,
          content: 'Demo Google Drive content. Connect a Google account to read real files.',
          truncated: false,
          demo: true,
        };
      }
      break;

    case 'gmail':
      if (operation === 'list_mail') {
        const query = readStringParam(params, 'query') ?? '';
        const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 25 });
        const messages = [
          {
            id: 'mock-gmail-1',
            threadId: 'mock-thread-1',
            subject: 'Weekly project update',
            from: 'Alice Rivera <alice@example.com>',
            date: '2026-01-15T08:15:00.000Z',
            snippet: 'Here is the summary of this week’s progress and next steps…',
          },
          {
            id: 'mock-gmail-2',
            threadId: 'mock-thread-2',
            subject: 'Invoice #1042',
            from: 'Billing <billing@example.com>',
            date: '2026-01-14T16:40:00.000Z',
            snippet: 'Your invoice for December is ready to view.',
          },
          {
            id: 'mock-gmail-3',
            threadId: 'mock-thread-3',
            subject: 'Design review notes',
            from: 'Sam Chen <sam@example.com>',
            date: '2026-01-13T11:05:00.000Z',
            snippet: 'Thanks for the feedback — I updated the mockups.',
          },
        ].filter(
          (message) =>
            !query ||
            message.subject.toLowerCase().includes(query.toLowerCase()) ||
            message.from.toLowerCase().includes(query.toLowerCase()),
        );
        return {
          messages: messages.slice(0, limit),
          resultSizeEstimate: messages.length,
          demo: true,
        };
      }
      if (operation === 'read_mail') {
        const messageId = readStringParam(params, 'messageId', { required: true })!;
        return {
          id: messageId,
          threadId: 'mock-thread-1',
          subject: 'Weekly project update',
          from: 'Alice Rivera <alice@example.com>',
          to: 'demo@example.com',
          date: '2026-01-15T08:15:00.000Z',
          snippet: 'Here is the summary of this week’s progress and next steps…',
          body: 'Hi team,\n\nHere is the summary of this week’s progress and next steps. This is demo Gmail data; connect a Google account to read real messages.\n\nThanks,\nAlice',
          demo: true,
        };
      }
      break;

    case 'google-calendar':
      if (operation === 'list_events') {
        const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
        const events = [
          {
            id: 'mock-event-1',
            summary: 'Product sync',
            description: 'Weekly product and engineering sync.',
            location: 'Google Meet',
            start: '2026-01-16T10:00:00.000Z',
            end: '2026-01-16T10:30:00.000Z',
            htmlLink: 'https://calendar.google.com/event?eid=mock-event-1',
            status: 'confirmed',
          },
          {
            id: 'mock-event-2',
            summary: 'Design review',
            description: 'Review connector workspace designs.',
            location: 'Room 2',
            start: '2026-01-17T14:00:00.000Z',
            end: '2026-01-17T15:00:00.000Z',
            htmlLink: 'https://calendar.google.com/event?eid=mock-event-2',
            status: 'confirmed',
          },
        ];
        return { events: events.slice(0, limit), demo: true };
      }
      if (operation === 'create_event') {
        const summary = readStringParam(params, 'summary', { required: true })!;
        const start = readStringParam(params, 'start', { required: true })!;
        const end = readStringParam(params, 'end', { required: true })!;
        const description = readStringParam(params, 'description');
        const location = readStringParam(params, 'location');
        return {
          id: 'mock-event-created',
          summary,
          description: description ?? null,
          location: location ?? null,
          start,
          end,
          htmlLink: 'https://calendar.google.com/event?eid=mock-event-created',
          status: 'confirmed',
          demo: true,
        };
      }
      break;

    case 'slack':
      if (operation === 'list_channels') {
        const limit = readIntParam(params, 'limit', { defaultValue: 50, min: 1, max: 200 });
        const channels = [
          {
            id: 'C_MOCK_GENERAL',
            name: 'general',
            isPrivate: false,
            numMembers: 24,
            topic: 'Company updates',
            purpose: 'General discussion',
          },
          {
            id: 'C_MOCK_PRODUCT',
            name: 'product',
            isPrivate: false,
            numMembers: 9,
            topic: 'Roadmap and launches',
            purpose: 'Product team coordination',
          },
          {
            id: 'C_MOCK_RANDOM',
            name: 'random',
            isPrivate: false,
            numMembers: 18,
            topic: '',
            purpose: 'Non-work banter',
          },
        ];
        return { channels: channels.slice(0, limit), demo: true };
      }
      if (operation === 'list_messages') {
        const channel = readStringParam(params, 'channel', { required: true })!;
        const limit = readIntParam(params, 'limit', { defaultValue: 20, min: 1, max: 100 });
        const messages = [
          {
            ts: '1768468800.000100',
            user: 'U_MOCK_ALICE',
            text: 'Morning everyone — connector demo data is ready to test.',
            threadTs: null,
          },
          {
            ts: '1768469100.000200',
            user: 'U_MOCK_SAM',
            text: 'Nice! I will try searching files and reading mail.',
            threadTs: null,
          },
        ];
        return { channel, messages: messages.slice(0, limit), demo: true };
      }
      break;

    case 'notion':
      if (operation === 'search_pages') {
        const query = readStringParam(params, 'query') ?? '';
        const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 50 });
        const pages = [
          {
            id: 'mock-notion-page-1',
            title: 'Team Handbook',
            url: 'https://www.notion.so/mock-notion-page-1',
            lastEditedTime: MOCK_NOW,
            parentType: 'workspace',
          },
          {
            id: 'mock-notion-page-2',
            title: 'Connector Launch Checklist',
            url: 'https://www.notion.so/mock-notion-page-2',
            lastEditedTime: '2026-01-14T12:00:00.000Z',
            parentType: 'page_id',
          },
        ].filter((page) => !query || page.title.toLowerCase().includes(query.toLowerCase()));
        return { pages: pages.slice(0, limit), demo: true };
      }
      if (operation === 'read_page') {
        const pageId = readStringParam(params, 'pageId', { required: true })!;
        return {
          id: pageId,
          title: 'Team Handbook',
          url: `https://www.notion.so/${pageId.replace(/-/g, '')}`,
          lastEditedTime: MOCK_NOW,
          blocks: [
            { id: 'mock-block-1', type: 'heading_1', text: 'Team Handbook' },
            {
              id: 'mock-block-2',
              type: 'paragraph',
              text: 'This is demo Notion content. Connect Notion to read real pages.',
            },
          ],
          content: 'Team Handbook\nThis is demo Notion content. Connect Notion to read real pages.',
          demo: true,
        };
      }
      break;

    case 'github':
      if (operation === 'list_repos') {
        const limit = readIntParam(params, 'limit', { defaultValue: 30, min: 1, max: 100 });
        const visibility = readEnumParam(
          params,
          'visibility',
          ['all', 'public', 'private'] as const,
          'all',
        );
        const repos = [
          {
            id: 1001,
            name: 'baanzon-chat',
            fullName: 'baanzon/baanzon-chat',
            private: true,
            description: 'AI workspace monorepo',
            htmlUrl: 'https://github.com/baanzon/baanzon-chat',
            defaultBranch: 'dev',
            language: 'TypeScript',
            updatedAt: MOCK_NOW,
          },
          {
            id: 1002,
            name: 'design-system',
            fullName: 'baanzon/design-system',
            private: false,
            description: 'Shared UI primitives',
            htmlUrl: 'https://github.com/baanzon/design-system',
            defaultBranch: 'main',
            language: 'TypeScript',
            updatedAt: '2026-01-10T09:00:00.000Z',
          },
        ].filter(
          (repo) =>
            visibility === 'all' || (visibility === 'private' ? repo.private : !repo.private),
        );
        return { repositories: repos.slice(0, limit), demo: true };
      }
      if (operation === 'list_issues') {
        const owner = readStringParam(params, 'owner', { required: true })!;
        const repo = readStringParam(params, 'repo', { required: true })!;
        const state = readEnumParam(params, 'state', ['open', 'closed', 'all'] as const, 'open');
        const limit = readIntParam(params, 'limit', { defaultValue: 30, min: 1, max: 100 });
        const issues = [
          {
            id: 2001,
            number: 42,
            title: 'Add connectors workspace',
            state: 'open',
            user: 'demo-user',
            labels: ['feature'],
            htmlUrl: `https://github.com/${owner}/${repo}/issues/42`,
            createdAt: MOCK_NOW,
            updatedAt: MOCK_NOW,
            pullRequest: false,
          },
          {
            id: 2002,
            number: 41,
            title: 'Fix token refresh retry',
            state: 'closed',
            user: 'demo-user',
            labels: ['bug'],
            htmlUrl: `https://github.com/${owner}/${repo}/issues/41`,
            createdAt: '2026-01-08T10:00:00.000Z',
            updatedAt: '2026-01-11T15:30:00.000Z',
            pullRequest: false,
          },
        ].filter((issue) => state === 'all' || issue.state === state);
        return { repository: `${owner}/${repo}`, issues: issues.slice(0, limit), demo: true };
      }
      break;

    case 'dropbox':
      if (operation === 'list_files') {
        const path = readStringParam(params, 'path') ?? '';
        const limit = readIntParam(params, 'limit', { defaultValue: 100, min: 1, max: 200 });
        const entries = [
          {
            id: 'id:mock-dropbox-1',
            name: 'Projects',
            pathDisplay: '/Projects',
            tag: 'folder',
            size: null,
            modified: MOCK_NOW,
          },
          {
            id: 'id:mock-dropbox-2',
            name: 'meeting-notes.txt',
            pathDisplay: '/meeting-notes.txt',
            tag: 'file',
            size: 2048,
            modified: '2026-01-13T09:20:00.000Z',
          },
        ];
        return { path, entries: entries.slice(0, limit), demo: true };
      }
      if (operation === 'search_files') {
        const query = readStringParam(params, 'query', { required: true })!;
        const limit = readIntParam(params, 'limit', { defaultValue: 20, min: 1, max: 100 });
        const matches = [
          {
            id: 'id:mock-dropbox-2',
            name: 'meeting-notes.txt',
            pathDisplay: '/meeting-notes.txt',
            tag: 'file',
            size: 2048,
          },
          {
            id: 'id:mock-dropbox-3',
            name: 'project-plan.md',
            pathDisplay: '/Projects/project-plan.md',
            tag: 'file',
            size: 5120,
          },
        ].filter((file) => file.name.toLowerCase().includes(query.toLowerCase()));
        return { query, matches: matches.slice(0, limit), demo: true };
      }
      if (operation === 'read_file') {
        const path = readStringParam(params, 'path', { required: true })!;
        const truncated = truncateText(
          `Demo Dropbox file at ${path}. Connect Dropbox to read real file contents.`,
        );
        return { path, ...truncated, demo: true };
      }
      break;

    case 'linear':
      if (operation === 'list_issues') {
        const teamId = readStringParam(params, 'teamId');
        const limit = readIntParam(params, 'limit', { defaultValue: 25, min: 1, max: 50 });
        const issues = [
          {
            id: 'mock-linear-1',
            identifier: 'ENG-101',
            title: 'Ship connector workspace',
            description: 'Finish catalog, connect flow and data browser.',
            priority: 2,
            state: 'In Progress',
            assignee: 'Demo User',
            url: 'https://linear.app/demo/issue/ENG-101',
            createdAt: MOCK_NOW,
            updatedAt: MOCK_NOW,
          },
          {
            id: 'mock-linear-2',
            identifier: 'ENG-102',
            title: 'Audit OAuth token storage',
            description: 'Confirm encrypted tokens never reach API responses.',
            priority: 1,
            state: 'Todo',
            assignee: 'Demo User',
            url: 'https://linear.app/demo/issue/ENG-102',
            createdAt: '2026-01-12T09:00:00.000Z',
            updatedAt: '2026-01-14T13:00:00.000Z',
          },
        ];
        return { teamId: teamId ?? null, issues: issues.slice(0, limit), demo: true };
      }
      if (operation === 'search_issues') {
        const query = readStringParam(params, 'query', { required: true })!;
        const limit = readIntParam(params, 'limit', { defaultValue: 25, min: 1, max: 50 });
        const issues = [
          {
            id: 'mock-linear-1',
            identifier: 'ENG-101',
            title: 'Ship connector workspace',
            state: 'In Progress',
            url: 'https://linear.app/demo/issue/ENG-101',
            updatedAt: MOCK_NOW,
          },
        ].filter(
          (issue) =>
            issue.title.toLowerCase().includes(query.toLowerCase()) ||
            issue.identifier.toLowerCase().includes(query.toLowerCase()),
        );
        return { query, issues: issues.slice(0, limit), demo: true };
      }
      break;

    default:
      break;
  }
  if (operation === 'list_items' || operation === 'search_items') {
    const query =
      operation === 'search_items' ? readStringParam(params, 'query', { required: true })! : '';
    const limit = readIntParam(params, 'limit', { defaultValue: 10, min: 1, max: 100 });
    const items = [
      {
        id: `mock-${provider}-1`,
        title: `${provider} demo record`,
        description:
          'Demo connector data; connect the provider with OAuth credentials for live records.',
      },
      {
        id: `mock-${provider}-2`,
        title: `${provider} sample item`,
        description: 'Second deterministic demo record.',
      },
    ].filter(
      (item) =>
        !query ||
        item.title.toLowerCase().includes(query.toLowerCase()) ||
        item.description.toLowerCase().includes(query.toLowerCase()),
    );
    return { items: items.slice(0, limit), demo: true };
  }
  if (operation === 'get_item') {
    const id = readStringParam(params, 'id', { required: true })!;
    return {
      id,
      title: `${provider} demo record`,
      description:
        'Demo connector data; connect the provider with OAuth credentials for live records.',
      demo: true,
    };
  }
  if (operation === 'create_item') {
    return {
      id: `mock-${provider}-created`,
      created: true,
      params,
      demo: true,
    };
  }
  throw new ConnectorError(
    'unknown_operation',
    `Unknown connector operation: ${provider}/${operation}`,
    404,
  );
}
