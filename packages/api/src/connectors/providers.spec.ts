import {
  findConnectorToolByName,
  getConnectorOAuthConfig,
  getConnectorProviderDefinition,
  getConnectorStateSecret,
  getConnectorToolDefinitions,
  isConnectorMockModeEnabled,
  listConnectorProviderDefinitions,
} from './providers';
import { CONNECTOR_TOOL_PREFIX, isConnectorToolName } from './toolProvider';
import { CONNECTOR_PROVIDERS } from './types';

describe('connector provider catalog', () => {
  it('defines the full provider catalog with unique tool names and auth metadata', () => {
    const definitions = listConnectorProviderDefinitions();
    expect(definitions.map((definition) => definition.id)).toEqual([...CONNECTOR_PROVIDERS]);
    expect(definitions.length).toBeGreaterThanOrEqual(60);
    expect(new Set(definitions.map((definition) => definition.id)).size).toBe(definitions.length);

    const requiredProviders = [
      'microsoft-365',
      'outlook',
      'microsoft-teams',
      'onedrive',
      'google-docs',
      'google-sheets',
      'jira',
      'confluence',
      'asana',
      'trello',
      'clickup',
      'airtable',
      'hubspot',
      'salesforce',
      'zendesk',
      'intercom',
      'stripe',
      'shopify',
      'zoom',
      'discord',
      'twilio',
      'figma',
      'miro',
      'box',
      'evernote',
      'todoist',
      'monday',
      'gitlab',
      'bitbucket',
      'azure-devops',
    ];
    const ids = new Set(definitions.map((definition) => definition.id));
    for (const provider of requiredProviders) {
      expect(ids.has(provider as (typeof CONNECTOR_PROVIDERS)[number])).toBe(true);
    }
    for (const definition of definitions) {
      expect(definition.name).toBeTruthy();
      expect(definition.description).toBeTruthy();
      expect(definition.category).toBeTruthy();
      expect(definition.envPrefix).toBeTruthy();
      expect(definition.authUrl.startsWith('https://')).toBe(true);
      expect(definition.tokenUrl.startsWith('https://')).toBe(true);
      expect(definition.permissions.length).toBeGreaterThan(0);
      expect(definition.operations.length).toBeGreaterThanOrEqual(2);
      expect(definition.operations.some((operation) => operation.operation === 'list_items')).toBe(
        Boolean(definition.rest),
      );
    }

    const tools = getConnectorToolDefinitions();
    const names = tools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of tools) {
      expect(tool.name.startsWith(CONNECTOR_TOOL_PREFIX)).toBe(true);
      expect(isConnectorToolName(tool.name)).toBe(true);
      expect(tool.parameters.type).toBe('object');
      expect(findConnectorToolByName(tool.name)?.tool.operation).toBe(tool.operation);
    }
    expect(isConnectorToolName('connector_unknown_tool')).toBe(false);
  });

  it('gives generic providers REST metadata for list/search/get/create operations', () => {
    const jira = getConnectorProviderDefinition('jira');
    expect(jira.rest?.baseUrl).toBe('https://api.atlassian.com/ex/jira');
    expect(Object.keys(jira.rest?.operations ?? {}).sort()).toEqual([
      'create_item',
      'get_item',
      'list_items',
      'search_items',
    ]);
    expect(jira.operations.map((operation) => operation.operation)).toEqual([
      'list_items',
      'search_items',
      'get_item',
      'create_item',
    ]);
    const legacy = getConnectorProviderDefinition('github');
    expect(legacy.rest).toBeUndefined();
  });

  it('covers the required operations for each provider', () => {
    const operations = Object.fromEntries(
      listConnectorProviderDefinitions().map((definition) => [
        definition.id,
        definition.operations.map((operation) => operation.operation),
      ]),
    );
    expect(operations['google-drive']).toEqual(
      expect.arrayContaining(['search_files', 'read_file']),
    );
    expect(operations.gmail).toEqual(expect.arrayContaining(['list_mail', 'read_mail']));
    expect(operations['google-calendar']).toEqual(
      expect.arrayContaining(['list_events', 'create_event']),
    );
    expect(operations.slack).toEqual(expect.arrayContaining(['list_channels', 'list_messages']));
    expect(operations.notion).toEqual(expect.arrayContaining(['search_pages', 'read_page']));
    expect(operations.github).toEqual(expect.arrayContaining(['list_repos', 'list_issues']));
    expect(operations.dropbox).toEqual(
      expect.arrayContaining(['list_files', 'search_files', 'read_file']),
    );
    expect(operations.linear).toEqual(expect.arrayContaining(['list_issues', 'search_issues']));
  });

  it('rejects unknown providers', () => {
    expect(() => getConnectorProviderDefinition('myspace')).toThrow('Unknown connector provider');
  });
});

describe('connector OAuth env configuration', () => {
  it('uses provider-specific env vars first and the shared Google app as fallback', () => {
    const env = {
      CONNECTORS_GOOGLE_CLIENT_ID: 'google-id',
      CONNECTORS_GOOGLE_CLIENT_SECRET: 'google-secret',
      CONNECTORS_GOOGLE_DRIVE_CLIENT_ID: 'drive-id',
      NODE_ENV: 'production',
    } as NodeJS.ProcessEnv;

    expect(getConnectorOAuthConfig('google-drive', env)).toMatchObject({
      clientId: 'drive-id',
      clientSecret: 'google-secret',
      configured: true,
      mode: 'oauth',
    });
    expect(getConnectorOAuthConfig('gmail', env)).toMatchObject({
      clientId: 'google-id',
      clientSecret: 'google-secret',
      configured: true,
      mode: 'oauth',
    });
    expect(getConnectorOAuthConfig('slack', env)).toMatchObject({
      configured: false,
      mode: 'unavailable',
    });
  });

  it('falls back to mock mode when credentials are absent outside production', () => {
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
    expect(isConnectorMockModeEnabled(env)).toBe(true);
    expect(getConnectorOAuthConfig('slack', env)).toMatchObject({
      configured: false,
      mode: 'mock',
    });

    const production = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
    expect(isConnectorMockModeEnabled(production)).toBe(false);
    expect(getConnectorOAuthConfig('slack', production).mode).toBe('unavailable');
  });

  it('honors explicit CONNECTORS_MOCK_MODE overrides', () => {
    expect(
      isConnectorMockModeEnabled({ NODE_ENV: 'production', CONNECTORS_MOCK_MODE: 'true' }),
    ).toBe(true);
    expect(isConnectorMockModeEnabled({ NODE_ENV: 'test', CONNECTORS_MOCK_MODE: 'false' })).toBe(
      false,
    );
  });
});

describe('connector OAuth state secret', () => {
  it('requires CONNECTORS_STATE_SECRET explicitly in production', () => {
    expect(() =>
      getConnectorStateSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'shared-secret',
      } as NodeJS.ProcessEnv),
    ).toThrow('CONNECTORS_STATE_SECRET');
    expect(
      getConnectorStateSecret({
        NODE_ENV: 'production',
        CONNECTORS_STATE_SECRET: 'dedicated-secret',
      } as NodeJS.ProcessEnv),
    ).toBe('dedicated-secret');
  });

  it('derives from JWT_SECRET outside production and fails when nothing is set', () => {
    expect(
      getConnectorStateSecret({ NODE_ENV: 'test', JWT_SECRET: 'jwt-secret' } as NodeJS.ProcessEnv),
    ).toBe('jwt-secret');
    expect(() => getConnectorStateSecret({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toThrow(
      'CONNECTORS_STATE_SECRET',
    );
  });
});
