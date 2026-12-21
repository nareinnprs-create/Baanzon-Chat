import {
  findConnectorToolByName,
  getConnectorOAuthConfig,
  getConnectorProviderDefinition,
  getConnectorToolDefinitions,
  isConnectorMockModeEnabled,
  listConnectorProviderDefinitions,
} from './providers';
import { CONNECTOR_TOOL_PREFIX, isConnectorToolName } from './toolProvider';
import { CONNECTOR_PROVIDERS } from './types';

describe('connector provider catalog', () => {
  it('defines all eight providers with unique tool names', () => {
    const definitions = listConnectorProviderDefinitions();
    expect(definitions.map((definition) => definition.id)).toEqual([...CONNECTOR_PROVIDERS]);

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
