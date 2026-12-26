import { OFFICE_PRINT_INSTRUCTIONS, escapeOfficeHtml, renderOfficeHtml } from './html';

describe('renderOfficeHtml', () => {
  it('renders a print-ready document with instructions, escaping and safe links', () => {
    const html = renderOfficeHtml('doc', 'Q3 <Plan>', {
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Summary & notes' },
        { id: 'b2', type: 'paragraph', text: '<script>alert(1)</script>' },
        { id: 'b3', type: 'list', items: ['Alpha', 'Beta'], ordered: true },
        { id: 'b4', type: 'code', language: 'ts', text: 'const x = 1 < 2;' },
        {
          id: 'b5',
          type: 'table',
          rows: [
            ['Name', 'Value'],
            ['A', '<b>bold</b>'],
          ],
          caption: 'Table caption',
        },
        {
          id: 'b6',
          type: 'link',
          text: 'Safe',
          url: 'https://example.com/path?a=1&b=2',
        },
        { id: 'b7', type: 'link', text: 'Bad', url: 'javascript:alert(1)' },
        {
          id: 'b8',
          type: 'image',
          url: 'data:image/png;base64,iVBORw0KGgo=',
          alt: 'Chart "one"',
          caption: 'Figure 1',
        },
      ],
    });

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Q3 &lt;Plan&gt; - Print</title>');
    expect(html).toContain(escapeOfficeHtml(OFFICE_PRINT_INSTRUCTIONS));
    expect(html).toContain('window.print()');
    expect(html).toContain('@media print');
    expect(html).toContain('.office-print-toolbar { display: none !important; }');
    expect(html).toContain('Q3 &lt;Plan&gt;');
    expect(html).toContain('Summary &amp; notes');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<ol><li>Alpha</li><li>Beta</li></ol>');
    expect(html).toContain('<pre><code data-language="ts">const x = 1 &lt; 2;</code></pre>');
    expect(html).toContain('<th>Name</th><th>Value</th>');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
    expect(html).toContain('href="https://example.com/path?a=1&amp;b=2"');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('<p>Bad</p>');
    expect(html).toContain(
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="Chart &quot;one&quot;">',
    );
    expect(html).toContain('Figure 1');
  });

  it('renders slides with page breaks, bullets, images and notes', () => {
    const html = renderOfficeHtml('slides', 'Deck', {
      slides: [
        { id: 's1', layout: 'title', title: 'Hello <Deck>', bullets: [], notes: '' },
        {
          id: 's2',
          layout: 'bullets',
          title: 'Risks',
          bullets: ['One', 'Two'],
          notes: 'Speaker note',
          image: { url: 'https://img.test/chart.png', alt: 'Chart' },
        },
      ],
    });

    expect(html).toContain('class="office-document office-slides"');
    expect(html).toContain('break-after: page');
    expect(html).toContain('Hello &lt;Deck&gt;');
    expect(html).toContain('<li>One</li><li>Two</li>');
    expect(html).toContain('Speaker note');
    expect(html).toContain('src="https://img.test/chart.png"');
  });

  it('renders sheets with evaluated formula values and escapes cells', () => {
    const html = renderOfficeHtml('sheet', 'Budget', {
      columns: [
        { id: 'c1', label: 'Item' },
        { id: 'c2', label: 'Cost' },
      ],
      rows: [
        { id: 'r1', cells: { c1: 'Hosting', c2: '10' } },
        { id: 'r2', cells: { c1: '<Total>', c2: '=SUM(B2:B2)' } },
      ],
    });

    expect(html).toContain('class="office-document office-sheet"');
    expect(html).toContain('<th>Item</th><th>Cost</th>');
    expect(html).toContain('<td>Hosting</td><td>10</td>');
    expect(html).toContain('<td>&lt;Total&gt;</td><td>10</td>');
    expect(html).not.toContain('=SUM');
  });

  it('escapes every HTML metacharacter', () => {
    expect(escapeOfficeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });
});
