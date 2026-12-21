import { buildActionFromFields } from '../actions';

describe('buildActionFromFields', () => {
  it('builds valid actions for each supported action type', () => {
    expect(buildActionFromFields('navigate', '', 'https://example.com')).toEqual({
      type: 'navigate',
      url: 'https://example.com',
    });
    expect(buildActionFromFields('click', '#go', '')).toEqual({ type: 'click', selector: '#go' });
    expect(buildActionFromFields('type', '#q', 'hello')).toEqual({
      type: 'type',
      selector: '#q',
      text: 'hello',
    });
    expect(buildActionFromFields('select', '#color', 'blue')).toEqual({
      type: 'select',
      selector: '#color',
      option: 'blue',
    });
    expect(buildActionFromFields('scroll', '', '300')).toEqual({ type: 'scroll', amount: 300 });
    expect(buildActionFromFields('wait', '#ready', '')).toEqual({
      type: 'wait',
      selector: '#ready',
    });
    expect(buildActionFromFields('wait', '', '250')).toEqual({ type: 'wait', ms: 250 });
    expect(buildActionFromFields('extractText', '', '')).toEqual({ type: 'extractText' });
    expect(buildActionFromFields('extractLinks', '#nav', '')).toEqual({
      type: 'extractLinks',
      selector: '#nav',
    });
    expect(buildActionFromFields('extractTables', '', '')).toEqual({ type: 'extractTables' });
    expect(buildActionFromFields('screenshot', '', 'full')).toEqual({
      type: 'screenshot',
      fullPage: true,
    });
    expect(buildActionFromFields('goBack', '', '')).toEqual({ type: 'goBack' });
    expect(buildActionFromFields('goForward', '', '')).toEqual({ type: 'goForward' });
    expect(buildActionFromFields('openTab', 'https://example.com', '')).toEqual({
      type: 'openTab',
      url: 'https://example.com',
    });
    expect(buildActionFromFields('switchTab', 'tab-2', '')).toEqual({
      type: 'switchTab',
      tabId: 'tab-2',
    });
    expect(buildActionFromFields('closeTab', 'tab-2', '')).toEqual({
      type: 'closeTab',
      tabId: 'tab-2',
    });
    expect(buildActionFromFields('listTabs', '', '')).toEqual({ type: 'listTabs' });
    expect(
      buildActionFromFields('fillForm', '[{"selector":"#name","value":"Ada"}]', '#submit'),
    ).toEqual({
      type: 'fillForm',
      fields: [{ selector: '#name', value: 'Ada' }],
      submitSelector: '#submit',
    });
  });

  it('returns null for incomplete or malformed actions', () => {
    expect(buildActionFromFields('navigate', '', '')).toBeNull();
    expect(buildActionFromFields('click', '', '')).toBeNull();
    expect(buildActionFromFields('select', '#color', '')).toBeNull();
    expect(buildActionFromFields('wait', '', 'abc')).toBeNull();
    expect(buildActionFromFields('switchTab', '', '')).toBeNull();
    expect(buildActionFromFields('fillForm', 'not-json', '')).toBeNull();
    expect(buildActionFromFields('fillForm', '[]', '')).toBeNull();
    expect(buildActionFromFields('fillForm', '[{"selector":""}]', '')).toBeNull();
  });
});
