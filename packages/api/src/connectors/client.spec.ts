import type { ConnectorFetch } from './types';
import { getConnectorProviderDefinition } from './providers';
import { executeConnectorOperation } from './client';
import { ConnectorError } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): {
  fetchImpl: ConnectorFetch;
  calls: Array<[string, RequestInit | undefined]>;
} {
  const calls: Array<[string, RequestInit | undefined]> = [];
  const fetchImpl: ConnectorFetch = async (url, init) => {
    calls.push([url, init]);
    return handler(url, init);
  };
  return { fetchImpl, calls };
}

function headersOf(init?: RequestInit): Record<string, string> {
  return (init?.headers ?? {}) as Record<string, string>;
}

describe('executeConnectorOperation with mocked fetch', () => {
  it('runs generic REST operations for catalog providers with mocked fetch', async () => {
    const { fetchImpl, calls } = mockFetch((url, init) => {
      if (url.includes('/rest/api/3/search/JIRA-1')) {
        return jsonResponse({ id: 'JIRA-1', key: 'JIRA-1', fields: { summary: 'Fix login' } });
      }
      if (url.includes('/rest/api/3/search') && init?.method === 'POST') {
        return jsonResponse({ id: 'JIRA-3', key: 'JIRA-3', self: url });
      }
      if (url.includes('/rest/api/3/search')) {
        return jsonResponse({ issues: [{ id: 'JIRA-1' }] });
      }
      return jsonResponse({});
    });
    const provider = getConnectorProviderDefinition('jira');

    const list = await executeConnectorOperation({
      provider,
      operation: 'list_items',
      params: { limit: 5 },
      accessToken: 'jira-token',
      mode: 'oauth',
      fetchImpl,
    });
    expect(list).toEqual({ issues: [{ id: 'JIRA-1' }] });
    expect(calls[0][0]).toBe('https://api.atlassian.com/ex/jira/rest/api/3/search?limit=5');
    expect(headersOf(calls[0][1]).Authorization).toBe('Bearer jira-token');

    await executeConnectorOperation({
      provider,
      operation: 'search_items',
      params: { query: 'login bug', limit: 10 },
      accessToken: 'jira-token',
      mode: 'oauth',
      fetchImpl,
    });
    expect(calls[1][0]).toBe(
      'https://api.atlassian.com/ex/jira/rest/api/3/search?q=login+bug&limit=10',
    );

    const one = await executeConnectorOperation({
      provider,
      operation: 'get_item',
      params: { id: 'JIRA-1' },
      accessToken: 'jira-token',
      mode: 'oauth',
      fetchImpl,
    });
    expect(one).toMatchObject({ key: 'JIRA-1' });
    expect(calls[2][0]).toBe('https://api.atlassian.com/ex/jira/rest/api/3/search/JIRA-1');

    await executeConnectorOperation({
      provider,
      operation: 'create_item',
      params: { title: 'New issue', description: 'Details' },
      accessToken: 'jira-token',
      mode: 'oauth',
      fetchImpl,
    });
    expect(calls[3][0]).toBe('https://api.atlassian.com/ex/jira/rest/api/3/search');
    expect(calls[3][1]?.method).toBe('POST');
    expect(JSON.parse(String(calls[3][1]?.body))).toEqual({
      title: 'New issue',
      description: 'Details',
    });

    await expect(
      executeConnectorOperation({
        provider,
        operation: 'search_items',
        params: {},
        accessToken: 'jira-token',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(
      executeConnectorOperation({
        provider,
        operation: 'get_item',
        params: {},
        accessToken: 'jira-token',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('returns deterministic mock data for generic providers', async () => {
    const provider = getConnectorProviderDefinition('jira');
    const list = (await executeConnectorOperation({
      provider,
      operation: 'list_items',
      params: { limit: 1 },
      mode: 'mock',
      fetchImpl: jest.fn() as unknown as ConnectorFetch,
    })) as { items: Array<{ id: string }>; demo: boolean };
    expect(list.demo).toBe(true);
    expect(list.items).toHaveLength(1);
    const created = await executeConnectorOperation({
      provider,
      operation: 'create_item',
      params: { title: 'Demo' },
      mode: 'mock',
      fetchImpl: jest.fn() as unknown as ConnectorFetch,
    });
    expect(created).toMatchObject({ created: true, demo: true });
  });

  it('searches and reads Google Drive files', async () => {
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.includes('/export') || url.includes('alt=media')) {
        return new Response('Quarterly plan content', { status: 200 });
      }
      if (url.includes('/files?q=')) {
        return jsonResponse({
          files: [
            {
              id: 'file-1',
              name: 'Plan.docx',
              mimeType: 'application/vnd.google-apps.document',
              modifiedTime: '2026-01-01T00:00:00Z',
              owners: [{ emailAddress: 'alice@example.com' }],
            },
          ],
        });
      }
      return jsonResponse({
        id: 'file-1',
        name: 'Plan.docx',
        mimeType: 'application/vnd.google-apps.document',
        webViewLink: 'https://docs.google.com/document/d/file-1',
      });
    });

    const provider = getConnectorProviderDefinition('google-drive');
    const search = (await executeConnectorOperation({
      provider,
      operation: 'search_files',
      params: { query: "Alice's plan", limit: 5 },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { files: Array<{ id: string; owners: string[] }> };
    expect(search.files).toHaveLength(1);
    expect(search.files[0]).toMatchObject({ id: 'file-1', owners: ['alice@example.com'] });
    expect(calls[0][0]).toContain('pageSize=5');
    expect(calls[0][0]).toContain('Alice%5C%27s+plan');
    expect(headersOf(calls[0][1]).Authorization).toBe('Bearer token-1');

    const read = (await executeConnectorOperation({
      provider,
      operation: 'read_file',
      params: { fileId: 'file-1' },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { content: string; truncated: boolean };
    expect(read).toMatchObject({ content: 'Quarterly plan content', truncated: false });
    expect(calls.some(([url]) => url.includes('/files/file-1/export'))).toBe(true);
  });

  it('lists and reads Gmail messages including decoded bodies', async () => {
    const body = Buffer.from('Hello from Gmail').toString('base64url');
    const { fetchImpl } = mockFetch((url) => {
      if (url.includes('/messages?')) {
        return jsonResponse({ messages: [{ id: 'm1', threadId: 't1' }], resultSizeEstimate: 1 });
      }
      if (url.includes('format=metadata')) {
        return jsonResponse({
          id: 'm1',
          threadId: 't1',
          snippet: 'Hello…',
          payload: {
            headers: [
              { name: 'Subject', value: 'Greeting' },
              { name: 'From', value: 'Alice <alice@example.com>' },
              { name: 'Date', value: 'Thu, 01 Jan 2026 00:00:00 +0000' },
            ],
          },
        });
      }
      return jsonResponse({
        id: 'm1',
        threadId: 't1',
        snippet: 'Hello…',
        payload: {
          mimeType: 'multipart/alternative',
          headers: [
            { name: 'Subject', value: 'Greeting' },
            { name: 'From', value: 'Alice <alice@example.com>' },
            { name: 'To', value: 'me@example.com' },
            { name: 'Date', value: 'Thu, 01 Jan 2026 00:00:00 +0000' },
          ],
          parts: [{ mimeType: 'text/plain', body: { data: body } }],
        },
      });
    });
    const provider = getConnectorProviderDefinition('gmail');
    const list = (await executeConnectorOperation({
      provider,
      operation: 'list_mail',
      params: { query: 'is:unread', limit: 3 },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { messages: Array<{ subject: string; from: string }> };
    expect(list.messages[0]).toMatchObject({
      subject: 'Greeting',
      from: 'Alice <alice@example.com>',
    });

    const read = (await executeConnectorOperation({
      provider,
      operation: 'read_mail',
      params: { messageId: 'm1' },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { body?: string; content: string; subject: string | null };
    expect(read.content).toBe('Hello from Gmail');
    expect(read.subject).toBe('Greeting');
  });

  it('lists and creates Google Calendar events', async () => {
    const { fetchImpl, calls } = mockFetch((url, init) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          summary: string;
          attendees?: Array<{ email: string }>;
        };
        return jsonResponse({
          id: 'evt-1',
          summary: body.summary,
          start: { dateTime: '2026-02-01T10:00:00Z' },
          end: { dateTime: '2026-02-01T11:00:00Z' },
          status: 'confirmed',
        });
      }
      return jsonResponse({
        items: [
          {
            id: 'evt-0',
            summary: 'Standup',
            start: { dateTime: '2026-02-01T09:00:00Z' },
            end: { dateTime: '2026-02-01T09:15:00Z' },
          },
        ],
      });
    });
    const provider = getConnectorProviderDefinition('google-calendar');
    const list = (await executeConnectorOperation({
      provider,
      operation: 'list_events',
      params: { limit: 4, timeMin: '2026-02-01T00:00:00Z' },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { events: Array<{ id: string }> };
    expect(list.events[0].id).toBe('evt-0');

    const created = (await executeConnectorOperation({
      provider,
      operation: 'create_event',
      params: {
        summary: 'Connector review',
        start: '2026-02-01T10:00:00Z',
        end: '2026-02-01T11:00:00Z',
        attendees: 'a@example.com, b@example.com',
      },
      accessToken: 'token-1',
      mode: 'oauth',
      fetchImpl,
    })) as { id: string; summary: string };
    expect(created).toMatchObject({ id: 'evt-1', summary: 'Connector review' });
    const postCall = calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      attendees: [{ email: 'a@example.com' }, { email: 'b@example.com' }],
    });
  });

  it('lists Slack channels and messages and maps auth failures', async () => {
    const { fetchImpl } = mockFetch((url, init) => {
      if (url.includes('conversations.list')) {
        if (headersOf(init).Authorization === 'Bearer expired') {
          return jsonResponse({ ok: false, error: 'invalid_auth' });
        }
        return jsonResponse({
          ok: true,
          channels: [{ id: 'C1', name: 'general', is_private: false, num_members: 12 }],
        });
      }
      if (url.includes('conversations.history')) {
        return jsonResponse({
          ok: true,
          messages: [{ ts: '1.2', user: 'U1', text: 'hello' }],
        });
      }
      return jsonResponse({ ok: false, error: 'invalid_auth' });
    });
    const provider = getConnectorProviderDefinition('slack');
    const channels = (await executeConnectorOperation({
      provider,
      operation: 'list_channels',
      params: {},
      accessToken: 'xoxb',
      mode: 'oauth',
      fetchImpl,
    })) as { channels: Array<{ id: string }> };
    expect(channels.channels[0]).toMatchObject({ id: 'C1', name: 'general' });

    const messages = (await executeConnectorOperation({
      provider,
      operation: 'list_messages',
      params: { channel: 'C1' },
      accessToken: 'xoxb',
      mode: 'oauth',
      fetchImpl,
    })) as { messages: Array<{ text: string }> };
    expect(messages.messages[0].text).toBe('hello');

    await expect(
      executeConnectorOperation({
        provider,
        operation: 'list_channels',
        params: {},
        accessToken: 'expired',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'provider_error', providerStatus: 401 });
  });

  it('searches and reads Notion pages', async () => {
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.endsWith('/v1/search')) {
        return jsonResponse({
          results: [
            {
              id: 'page-1',
              url: 'https://notion.so/page-1',
              last_edited_time: '2026-01-01T00:00:00Z',
              parent: { type: 'workspace' },
              properties: { Name: { type: 'title', title: [{ plain_text: 'Roadmap' }] } },
            },
          ],
        });
      }
      if (url.includes('/v1/pages/page-1')) {
        return jsonResponse({
          id: 'page-1',
          url: 'https://notion.so/page-1',
          properties: { Name: { type: 'title', title: [{ plain_text: 'Roadmap' }] } },
        });
      }
      return jsonResponse({
        results: [
          {
            id: 'b1',
            type: 'paragraph',
            paragraph: { rich_text: [{ plain_text: 'First block' }] },
          },
          { id: 'b2', type: 'child_page', child_page: { title: 'Subpage' } },
        ],
      });
    });
    const provider = getConnectorProviderDefinition('notion');
    const search = (await executeConnectorOperation({
      provider,
      operation: 'search_pages',
      params: { query: 'Road' },
      accessToken: 'secret',
      mode: 'oauth',
      fetchImpl,
    })) as { pages: Array<{ title: string }> };
    expect(search.pages[0].title).toBe('Roadmap');
    expect(headersOf(calls[0][1])['Notion-Version']).toBe('2022-06-28');

    const page = (await executeConnectorOperation({
      provider,
      operation: 'read_page',
      params: { pageId: 'page-1' },
      accessToken: 'secret',
      mode: 'oauth',
      fetchImpl,
    })) as { content: string; title: string };
    expect(page.title).toBe('Roadmap');
    expect(page.content).toBe('First block\nSubpage');
  });

  it('lists GitHub repositories and issues', async () => {
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.includes('/user/repos')) {
        return jsonResponse([
          {
            id: 1,
            name: 'repo',
            full_name: 'octo/repo',
            private: true,
            html_url: 'https://github.com/octo/repo',
          },
        ]);
      }
      return jsonResponse([
        {
          id: 2,
          number: 7,
          title: 'Bug',
          state: 'open',
          user: { login: 'octo' },
          labels: [{ name: 'bug' }],
          html_url: 'https://github.com/octo/repo/issues/7',
        },
      ]);
    });
    const provider = getConnectorProviderDefinition('github');
    const repos = (await executeConnectorOperation({
      provider,
      operation: 'list_repos',
      params: { visibility: 'private', limit: 10 },
      accessToken: 'gho',
      mode: 'oauth',
      fetchImpl,
    })) as { repositories: Array<{ fullName: string }> };
    expect(repos.repositories[0].fullName).toBe('octo/repo');
    expect(headersOf(calls[0][1])['User-Agent']).toBe('BaanzonChat');

    const issues = (await executeConnectorOperation({
      provider,
      operation: 'list_issues',
      params: { owner: 'octo', repo: 'repo', state: 'open' },
      accessToken: 'gho',
      mode: 'oauth',
      fetchImpl,
    })) as { issues: Array<{ number: number; labels: string[] }> };
    expect(issues.issues[0]).toMatchObject({ number: 7, labels: ['bug'] });
  });

  it('lists, searches and reads Dropbox files', async () => {
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.includes('list_folder')) {
        return jsonResponse({
          entries: [
            { '.tag': 'file', id: 'id:1', name: 'notes.txt', path_display: '/notes.txt', size: 10 },
          ],
          has_more: false,
        });
      }
      if (url.includes('search_v2')) {
        return jsonResponse({
          matches: [{ metadata: { metadata: { '.tag': 'file', id: 'id:1', name: 'notes.txt' } } }],
        });
      }
      return new Response('Dropbox file text', { status: 200 });
    });
    const provider = getConnectorProviderDefinition('dropbox');
    const listed = (await executeConnectorOperation({
      provider,
      operation: 'list_files',
      params: { path: '' },
      accessToken: 'dbx',
      mode: 'oauth',
      fetchImpl,
    })) as { entries: Array<{ name: string }> };
    expect(listed.entries[0].name).toBe('notes.txt');

    const searched = (await executeConnectorOperation({
      provider,
      operation: 'search_files',
      params: { query: 'notes' },
      accessToken: 'dbx',
      mode: 'oauth',
      fetchImpl,
    })) as { matches: Array<{ name: string }> };
    expect(searched.matches[0].name).toBe('notes.txt');

    const read = (await executeConnectorOperation({
      provider,
      operation: 'read_file',
      params: { path: '/notes.txt' },
      accessToken: 'dbx',
      mode: 'oauth',
      fetchImpl,
    })) as { content: string };
    expect(read.content).toBe('Dropbox file text');
    const download = calls.find(([url]) => url.includes('/files/download'));
    expect(headersOf(download?.[1])['Dropbox-API-Arg']).toBe(
      JSON.stringify({ path: '/notes.txt' }),
    );
  });

  it('lists and searches Linear issues', async () => {
    const { fetchImpl } = mockFetch((_url, init) => {
      const body = JSON.parse(String(init?.body)) as { query: string };
      if (body.query.includes('searchIssues')) {
        return jsonResponse({
          data: {
            searchIssues: {
              nodes: [
                {
                  id: 'i1',
                  identifier: 'ENG-1',
                  title: 'Connector bug',
                  state: { name: 'Todo' },
                  url: 'https://linear.app/i1',
                },
              ],
            },
          },
        });
      }
      return jsonResponse({
        data: {
          issues: {
            nodes: [
              {
                id: 'i2',
                identifier: 'ENG-2',
                title: 'Other issue',
                state: { name: 'Done' },
                assignee: { name: 'Alice' },
                url: 'https://linear.app/i2',
              },
            ],
          },
        },
      });
    });
    const provider = getConnectorProviderDefinition('linear');
    const listed = (await executeConnectorOperation({
      provider,
      operation: 'list_issues',
      params: { limit: 5 },
      accessToken: 'lin',
      mode: 'oauth',
      fetchImpl,
    })) as { issues: Array<{ identifier: string; assignee: string | null }> };
    expect(listed.issues[0]).toMatchObject({ identifier: 'ENG-2', assignee: 'Alice' });

    const searched = (await executeConnectorOperation({
      provider,
      operation: 'search_issues',
      params: { query: 'bug' },
      accessToken: 'lin',
      mode: 'oauth',
      fetchImpl,
    })) as { issues: Array<{ identifier: string }> };
    expect(searched.issues[0].identifier).toBe('ENG-1');
  });

  it('returns mock data without network access in mock mode', async () => {
    const fetchImpl = jest.fn() as unknown as ConnectorFetch;
    const provider = getConnectorProviderDefinition('slack');
    const result = (await executeConnectorOperation({
      provider,
      operation: 'list_channels',
      params: {},
      mode: 'mock',
      fetchImpl,
    })) as { channels: Array<{ name: string }>; demo: boolean };
    expect(result.demo).toBe(true);
    expect(result.channels.length).toBeGreaterThan(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('validates parameters and unknown operations', async () => {
    const provider = getConnectorProviderDefinition('github');
    const fetchImpl = jest.fn() as unknown as ConnectorFetch;
    await expect(
      executeConnectorOperation({
        provider,
        operation: 'list_issues',
        params: {},
        accessToken: 'gho',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(
      executeConnectorOperation({
        provider,
        operation: 'delete_repo',
        params: {},
        accessToken: 'gho',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toBeInstanceOf(ConnectorError);
    await expect(
      executeConnectorOperation({
        provider,
        operation: 'list_repos',
        params: { limit: 500 },
        accessToken: 'gho',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('maps non-OK provider responses to provider_error', async () => {
    const provider = getConnectorProviderDefinition('google-drive');
    const { fetchImpl } = mockFetch(() =>
      jsonResponse({ error: { message: 'Rate limit exceeded' } }, 429),
    );
    await expect(
      executeConnectorOperation({
        provider,
        operation: 'search_files',
        params: {},
        accessToken: 'token',
        mode: 'oauth',
        fetchImpl,
      }),
    ).rejects.toMatchObject({
      code: 'provider_error',
      providerStatus: 429,
      message: expect.stringContaining('Rate limit exceeded'),
    });
  });
});
