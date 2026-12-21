import {
  buildOfficeAssistPrompt,
  createOfficeAssist,
  deterministicDocGenerate,
  deterministicDocRewrite,
  deterministicSheetGenerate,
  deterministicSheetRewrite,
  deterministicSlidesGenerate,
  deterministicSlidesRewrite,
  parseAssistModelContent,
} from './ai';

describe('office assist deterministic writers', () => {
  it('generates document blocks from a prompt with list items', () => {
    const content = deterministicDocGenerate('Launch plan\n- Research\n- Build');
    expect(content.blocks[0]).toMatchObject({ type: 'heading', text: 'Launch plan' });
    expect(content.blocks.some((block) => block.type === 'list')).toBe(true);
    const list = content.blocks.find((block) => block.type === 'list');
    expect(list?.items).toEqual(['Research', 'Build']);
  });

  it('rewrites document content according to the instruction', () => {
    const source = {
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Hello world' },
        { id: 'b2', type: 'paragraph', text: 'First sentence. Second sentence.' },
      ],
    };
    const upper = deterministicDocRewrite(source, 'make uppercase');
    expect(upper.blocks[0].text).toBe('HELLO WORLD');
    const short = deterministicDocRewrite(source, 'make shorter');
    expect(short.blocks[1].text).toBe('First sentence.');
    const bullets = deterministicDocRewrite(source, 'turn into bullets');
    expect(bullets.blocks.some((block) => block.type === 'list')).toBe(true);
    const fallback = deterministicDocRewrite(source, 'be friendly');
    expect(fallback.blocks[0].text).toBe('Hello world (be friendly)');
  });

  it('generates and rewrites slides', () => {
    const deck = deterministicSlidesGenerate('Roadmap\n- Ship docs\n- Ship slides');
    expect(deck.slides[0]).toMatchObject({ layout: 'title', title: 'Roadmap' });
    expect(deck.slides.length).toBeGreaterThanOrEqual(2);
    const rewritten = deterministicSlidesRewrite(deck, 'lowercase');
    expect(rewritten.slides[0].title).toBe('roadmap');
  });

  it('generates and rewrites sheets, preserving formulas', () => {
    const parsed = deterministicSheetGenerate('Name,Score\nAlice,10\nBob,20');
    expect(parsed.columns.map((column) => column.label)).toEqual(['Name', 'Score']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].cells['col-1']).toBe('Alice');

    const rewritten = deterministicSheetRewrite(
      {
        columns: [
          { id: 'col-1', label: 'Item' },
          { id: 'col-2', label: 'Value' },
        ],
        rows: [{ id: 'row-1', cells: { 'col-1': 'total', 'col-2': '=SUM(A1:A1)' } }],
      },
      'uppercase',
    );
    expect(rewritten.columns[0].label).toBe('ITEM');
    expect(rewritten.rows[0].cells['col-1']).toBe('TOTAL');
    expect(rewritten.rows[0].cells['col-2']).toBe('=SUM(A1:A1)');
  });
});

describe('office assist model path', () => {
  it('builds a schema-aware prompt', () => {
    const prompt = buildOfficeAssistPrompt({
      kind: 'doc',
      action: 'rewrite',
      prompt: 'Shorten it',
      content: { blocks: [{ type: 'paragraph', text: 'Long text' }] },
    });
    expect(prompt).toContain('Document kind: doc. Action: rewrite.');
    expect(prompt).toContain('Long text');
    expect(prompt).toContain('Shorten it');
  });

  it('parses fenced JSON and rejects invalid content', () => {
    const parsed = parseAssistModelContent(
      'doc',
      '```json\n{"blocks":[{"type":"paragraph","text":"Model text"}]}\n```',
    );
    expect(parsed).toMatchObject({
      blocks: [expect.objectContaining({ type: 'paragraph', text: 'Model text' })],
    });
    expect(parseAssistModelContent('doc', 'not json')).toBeNull();
    expect(parseAssistModelContent('doc', '{"blocks":"wrong"}')).toBeNull();
  });

  it('uses model output when valid and falls back on failure', async () => {
    const llm = {
      complete: jest.fn(async () => '{"blocks":[{"type":"paragraph","text":"From model"}]}'),
    };
    const assist = createOfficeAssist({ llm });
    const result = await assist({ kind: 'doc', action: 'generate', prompt: 'Write' });
    expect(result.source).toBe('model');
    expect(result.fallback).toBe(false);
    expect(result.content).toMatchObject({
      blocks: [expect.objectContaining({ text: 'From model' })],
    });
    expect(llm.complete).toHaveBeenCalledWith(expect.stringContaining('Write'), expect.anything());

    const failing = createOfficeAssist({
      llm: { complete: jest.fn(async () => Promise.reject(new Error('down'))) },
    });
    const fallback = await failing({ kind: 'doc', action: 'generate', prompt: 'Write a brief' });
    expect(fallback.source).toBe('deterministic');
    expect(fallback.fallback).toBe(true);
    expect((fallback.content as { blocks: Array<{ text: string }> }).blocks).toEqual(
      expect.arrayContaining([expect.objectContaining({ text: 'Write a brief' })]),
    );

    const garbage = createOfficeAssist({ llm: { complete: jest.fn(async () => 'nope') } });
    const garbageResult = await garbage({
      kind: 'doc',
      action: 'generate',
      prompt: 'Write a brief',
    });
    expect(garbageResult.source).toBe('deterministic');
  });
});
