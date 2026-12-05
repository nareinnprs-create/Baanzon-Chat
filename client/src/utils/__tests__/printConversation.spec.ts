import { buildPrintableHtml, escapeHtml } from '../printConversation';

describe('escapeHtml', () => {
  it('escapes every character that can break out of the document', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
    expect(escapeHtml("it's & that")).toBe('it&#39;s &amp; that');
  });
});

describe('buildPrintableHtml', () => {
  const conversation = {
    title: 'Renault research',
    exportedAt: '2026-12-04 10:00',
    messages: [
      { id: 'm1', text: 'What is Renault?', isCreatedBy: 'user' },
      { id: 'm2', text: 'A French car maker.', isCreatedBy: 'assistant' },
    ],
  };

  it('renders the title, both turns and the brand footer', () => {
    const html = buildPrintableHtml(conversation);
    expect(html).toContain('<title>Renault research</title>');
    expect(html).toContain('What is Renault?');
    expect(html).toContain('A French car maker.');
    expect(html).toContain('class="turn assistant"');
    expect(html).toContain('OPRAIZ Technology Pvt Ltd');
  });

  it('labels the speakers without leaking internal role names', () => {
    const html = buildPrintableHtml(conversation);
    expect(html).toContain('>You<');
    expect(html).toContain('>Baanzon<');
    expect(html).not.toContain('assistant</div>');
  });

  it('escapes message content instead of embedding it', () => {
    const html = buildPrintableHtml({
      ...conversation,
      messages: [{ id: 'm1', text: '<img src=x onerror=alert(1)>', isCreatedBy: 'user' }],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('keeps newlines intact so paragraphs survive printing', () => {
    const html = buildPrintableHtml({
      ...conversation,
      messages: [{ id: 'm1', text: 'line one\nline two', isCreatedBy: 'assistant' }],
    });
    expect(html).toContain('line one\nline two');
    expect(html).toContain('white-space: pre-wrap');
  });
});
