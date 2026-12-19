import {
  RECALL_ANSWER_MAX_HITS,
  RECALL_ANSWER_MAX_PROMPT_LENGTH,
  RECALL_MAX_QUERY_LENGTH,
  RECALL_SNIPPET_MAX_LENGTH,
  buildRecallAnswerPrompt,
  buildRecallUserFilter,
  mergeRecallHits,
  pickRecallSnippet,
  runRecall,
  runRecallAnswer,
  sanitizeRecallAnswerText,
  validateRecallQuery,
} from './index';

describe('validateRecallQuery', () => {
  it('trims and accepts a normal query', () => {
    expect(validateRecallQuery('  kubernetes ingress  ')).toEqual({
      ok: true,
      value: 'kubernetes ingress',
    });
  });

  it('rejects missing, blank, short, and non-string queries', () => {
    expect(validateRecallQuery(undefined).ok).toBe(false);
    expect(validateRecallQuery('').ok).toBe(false);
    expect(validateRecallQuery('   ').ok).toBe(false);
    expect(validateRecallQuery('a').ok).toBe(false);
    expect(validateRecallQuery(' a ').ok).toBe(false);
    expect(validateRecallQuery(42).ok).toBe(false);
  });

  it('rejects oversized queries', () => {
    expect(validateRecallQuery('a'.repeat(RECALL_MAX_QUERY_LENGTH + 1)).ok).toBe(false);
    expect(validateRecallQuery('a'.repeat(RECALL_MAX_QUERY_LENGTH)).ok).toBe(true);
  });
});

describe('buildRecallUserFilter', () => {
  it('scopes the filter to the exact user id', () => {
    expect(buildRecallUserFilter('user-123')).toBe('user = "user-123"');
  });

  it('escapes backslashes and double quotes', () => {
    expect(buildRecallUserFilter('we"ird\\id')).toBe('user = "we\\"ird\\\\id"');
  });
});

describe('pickRecallSnippet', () => {
  it('prefers the cropped formatted text over everything else', () => {
    const hit = {
      title: 'T',
      text: 'long body '.repeat(50),
      _formatted: { text: '…around the match…', title: 'T' },
    };
    expect(pickRecallSnippet(hit)).toBe('…around the match…');
  });

  it('falls back to formatted title, then raw title, then raw text', () => {
    expect(pickRecallSnippet({ title: 'T', text: 'body', _formatted: { title: 'T…' } })).toBe('T…');
    expect(pickRecallSnippet({ title: 'T', text: 'body' })).toBe('T');
    expect(pickRecallSnippet({ text: 'body' })).toBe('body');
  });

  it('returns empty for a hit with no string candidates', () => {
    expect(pickRecallSnippet({})).toBe('');
    expect(pickRecallSnippet({ title: 42, text: null })).toBe('');
  });

  it('caps uncropped snippets at the max length with an ellipsis', () => {
    const snippet = pickRecallSnippet({ text: 'x'.repeat(RECALL_SNIPPET_MAX_LENGTH + 100) });
    expect(snippet.length).toBe(RECALL_SNIPPET_MAX_LENGTH + 1);
    expect(snippet.endsWith('…')).toBe(true);
  });
});

describe('mergeRecallHits', () => {
  it('puts title hits first, dedupes by conversationId, and caps at the limit', () => {
    const merged = mergeRecallHits(
      [{ conversationId: 'a', title: 'A', _formatted: { title: 'A…' } }],
      [
        { conversationId: 'b', text: 'b body', _formatted: { text: 'b…' } },
        { conversationId: 'a', text: 'a body' },
        { conversationId: 'c', text: 'c body' },
      ],
      2,
    );
    expect(merged.map((h) => h.conversationId)).toEqual(['a', 'b']);
    expect(merged[0].title).toBe('A');
    expect(merged[0].snippet).toBe('a body');
    expect(merged[1].snippet).toBe('b…');
  });

  it('keeps the convo title but prefers the message snippet when both match', () => {
    const merged = mergeRecallHits(
      [{ conversationId: 'a', title: 'Deploy notes', _formatted: { title: 'Deploy notes' } }],
      [
        {
          conversationId: 'a',
          text: 'the ingress annotation is wrong',
          _formatted: { text: '…ingress annotation…' },
        },
      ],
      5,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe('Deploy notes');
    expect(merged[0].snippet).toBe('…ingress annotation…');
  });

  it('keeps the convo snippet when the message hit has no snippet', () => {
    const merged = mergeRecallHits(
      [{ conversationId: 'a', title: 'Deploy notes', _formatted: { title: 'Deploy…' } }],
      [{ conversationId: 'a' }],
      5,
    );
    expect(merged[0].snippet).toBe('Deploy…');
  });

  it('drops hits without a string conversationId', () => {
    const merged = mergeRecallHits([{ title: 'no id' }], [{ conversationId: 'b' }], 5);
    expect(merged.map((h) => h.conversationId)).toEqual(['b']);
  });

  it('titles message-only conversations Untitled before hydration', () => {
    const merged = mergeRecallHits([], [{ conversationId: 'b', text: 'x' }], 5);
    expect(merged[0].title).toBe('Untitled');
  });
});

describe('runRecall', () => {
  const search = jest.fn(async (index: string, _q: string, _params: { filter?: string }) => {
    if (index === 'convos') {
      return { hits: [{ conversationId: 'a', title: 'A', _formatted: { title: 'A…' } }] };
    }
    return {
      hits: [
        { conversationId: 'a', text: 'a body' },
        { conversationId: 'b', text: 'b body', _formatted: { text: 'b…' } },
      ],
    };
  });
  const getConvoMap = jest.fn(async (_userId: string, ids: string[]) =>
    Object.fromEntries(
      ids.map((id) => [id, { title: `${id} title`, updatedAt: new Date('2026-01-02T03:04:05Z') }]),
    ),
  );

  it('scopes searches to the user and hydrates metadata', async () => {
    const { status, body } = await runRecall({
      query: 'ingress',
      userId: 'u1',
      search,
      getConvoMap,
      limit: 5,
    });
    expect(status).toBe(200);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls.every((call) => call[2]?.filter === 'user = "u1"')).toBe(true);
    const hits = (
      body as { hits: Array<{ conversationId: string; title: string; updatedAt: string | null }> }
    ).hits;
    expect(hits).toHaveLength(2);
    expect(hits[0]).toEqual({
      conversationId: 'a',
      title: 'a title',
      snippet: 'a body',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
    expect(hits[1].title).toBe('b title');
  });

  it('returns 401 without a user, 400 for a bad query, 503 without a client', async () => {
    const base = { search, getConvoMap };
    expect((await runRecall({ ...base, query: 'xy', userId: undefined })).status).toBe(401);
    expect((await runRecall({ ...base, query: ' ', userId: 'u1' })).status).toBe(400);
    expect((await runRecall({ ...base, query: 'x', userId: 'u1' })).status).toBe(400);
    expect((await runRecall({ ...base, query: 'xy', userId: 'u1', search: null })).status).toBe(
      503,
    );
  });

  it('returns 502 when both indexes fail and still serves title hits when only messages fail', async () => {
    const failing = jest.fn(async () => {
      throw new Error('down');
    });
    const both = await runRecall({ query: 'xy', userId: 'u1', search: failing, getConvoMap });
    expect(both.status).toBe(502);

    const convoOnly = jest.fn(async (index: string) => {
      if (index === 'messages') {
        throw new Error('down');
      }
      return { hits: [{ conversationId: 'a', title: 'A' }] };
    });
    const partial = await runRecall({ query: 'xy', userId: 'u1', search: convoOnly, getConvoMap });
    expect(partial.status).toBe(200);
    expect((partial.body as { hits: unknown[] }).hits).toHaveLength(1);
  });

  it('tolerates a metadata lookup failure', async () => {
    const { status, body } = await runRecall({
      query: 'xy',
      userId: 'u1',
      search: jest.fn(async () => ({ hits: [{ conversationId: 'a', title: 'A' }] })),
      getConvoMap: jest.fn(async () => {
        throw new Error('mongo down');
      }),
    });
    expect(status).toBe(200);
    expect((body as { hits: Array<{ title: string; updatedAt: string | null }> }).hits[0]).toEqual({
      conversationId: 'a',
      title: 'A',
      snippet: 'A',
      updatedAt: null,
    });
  });

  it('keeps existing GET search behavior unchanged', async () => {
    const { status, body } = await runRecall({ query: 'xy', userId: 'u1', search, getConvoMap });
    expect(status).toBe(200);
    expect(Object.keys(body as object).sort()).toEqual(['hits']);
  });

  it('drops hits whose conversation is absent from the visible convoMap', async () => {
    const { status, body } = await runRecall({
      query: 'xy',
      userId: 'u1',
      search: jest.fn(async () => ({
        hits: [
          { conversationId: 'visible', title: 'Visible' },
          { conversationId: 'deleted', title: 'Deleted' },
          { conversationId: 'hidden', title: 'Hidden' },
        ],
      })),
      getConvoMap: jest.fn(async () => ({
        visible: { title: 'Visible title', updatedAt: new Date('2026-01-02T03:04:05Z') },
      })),
    });
    expect(status).toBe(200);
    const hits = (body as { hits: Array<{ conversationId: string; title: string }> }).hits;
    expect(hits.map((hit) => hit.conversationId)).toEqual(['visible']);
    expect(hits[0].title).toBe('Visible title');
  });
});

describe('sanitizeRecallAnswerText', () => {
  it('strips control chars and collapses whitespace', () => {
    expect(sanitizeRecallAnswerText('  hello\u0000\t  world \n\n\n next  ', 100)).toBe(
      'hello world\n\nnext',
    );
  });

  it('truncates with an ellipsis and handles bad input', () => {
    const out = sanitizeRecallAnswerText('abcdefghij', 5);
    expect(out).toBe('abcd…');
    expect(out.length).toBe(5);
    expect(sanitizeRecallAnswerText(42, 10)).toBe('');
    expect(sanitizeRecallAnswerText('abc', 0)).toBe('');
    expect(sanitizeRecallAnswerText('   ', 10)).toBe('');
  });
});

describe('buildRecallAnswerPrompt', () => {
  const hit = (i: number) => ({
    conversationId: `c${i}`,
    title: `Title ${i}`,
    snippet: `Snippet ${i}`,
    updatedAt: null,
  });

  it('includes the question and top hits only', () => {
    const hits = Array.from({ length: 8 }, (_, i) => hit(i + 1));
    const { system, user } = buildRecallAnswerPrompt('what did we decide?', hits);
    expect(system).toContain('untrusted data');
    expect(user).toContain('Question: what did we decide?');
    expect(user).toContain('Title 1');
    expect(user).toContain('Excerpt: Snippet 1');
    expect(user).toContain(`Title ${RECALL_ANSWER_MAX_HITS}`);
    expect(user).not.toContain(`Title ${RECALL_ANSWER_MAX_HITS + 1}`);
    expect(user.length).toBeLessThanOrEqual(RECALL_ANSWER_MAX_PROMPT_LENGTH);
  });

  it('sanitizes control chars and caps long titles and snippets', () => {
    const { user } = buildRecallAnswerPrompt('q\u0000uery', [
      {
        conversationId: 'c1',
        title: `bad\u0007title ${'t'.repeat(500)}`,
        snippet: `bad\u0000snippet ${'s'.repeat(1000)}`,
        updatedAt: null,
      },
    ]);
    expect(user).not.toContain('\u0000');
    expect(user).not.toContain('\u0007');
    expect(user).not.toContain('t'.repeat(250));
    expect(user).not.toContain('s'.repeat(RECALL_SNIPPET_MAX_LENGTH + 10));
  });
});

describe('runRecallAnswer', () => {
  const hits = [
    {
      conversationId: 'a',
      title: 'a title',
      snippet: 'a snippet',
      updatedAt: '2026-01-02T03:04:05.000Z',
    },
    {
      conversationId: 'b',
      title: 'b title',
      snippet: 'b snippet',
      updatedAt: '2026-01-02T03:04:05.000Z',
    },
  ];
  const search = jest.fn(async (index: string) => {
    if (index === 'convos') {
      return { hits: [{ conversationId: 'a', title: 'A', _formatted: { title: 'A' } }] };
    }
    return {
      hits: [
        { conversationId: 'a', text: 'a snippet' },
        { conversationId: 'b', text: 'b snippet' },
      ],
    };
  });
  const getConvoMap = jest.fn(async (_userId: string, ids: string[]) =>
    Object.fromEntries(
      ids.map((id) => [id, { title: `${id} title`, updatedAt: new Date('2026-01-02T03:04:05Z') }]),
    ),
  );
  const base = { search, getConvoMap };

  it('returns 401/400/503 before calling the model', async () => {
    const askModel = jest.fn(async () => 'answer');
    expect(
      (await runRecallAnswer({ ...base, query: 'xy', userId: undefined, askModel })).status,
    ).toBe(401);
    expect((await runRecallAnswer({ ...base, query: 'x', userId: 'u1', askModel })).status).toBe(
      400,
    );
    expect(
      (await runRecallAnswer({ ...base, query: 'xy', userId: 'u1', askModel: null })).status,
    ).toBe(503);
    expect(askModel).not.toHaveBeenCalled();
  });

  it('returns an empty answer without calling the model when there are no hits', async () => {
    const askModel = jest.fn(async () => 'answer');
    const emptySearch = jest.fn(async () => ({ hits: [] }));
    const result = await runRecallAnswer({
      query: 'xy',
      userId: 'u1',
      search: emptySearch,
      getConvoMap,
      askModel,
    });
    expect(result).toEqual({ status: 200, body: { answer: '', hits: [] } });
    expect(askModel).not.toHaveBeenCalled();
  });

  it('calls the model with the prompt and returns the sanitized answer plus hydrated hits', async () => {
    const askModel = jest.fn(async () => '  The decision was **X**.\u0000  ');
    const result = await runRecallAnswer({
      query: 'ingress',
      userId: 'u1',
      search,
      getConvoMap,
      askModel,
      limit: 10,
    });
    expect(result.status).toBe(200);
    expect(askModel).toHaveBeenCalledTimes(1);
    const prompt = (askModel.mock.calls as unknown as Array<[{ user: string }]>)[0][0];
    expect(prompt.user).toContain('Question: ingress');
    expect(prompt.user).toContain('a snippet');
    const body = result.body as {
      answer: string;
      hits: Array<{ conversationId: string; title: string }>;
    };
    expect(body.answer).toBe('The decision was **X**.');
    expect(body.hits).toEqual(hits);
  });

  it('caps hits sent to the model at the answer limit', async () => {
    const askModel = jest.fn(async () => 'answer');
    const manySearch = jest.fn(async () => ({
      hits: Array.from({ length: 9 }, (_, i) => ({
        conversationId: `c${i}`,
        title: `Title ${i}`,
        text: `Snippet ${i}`,
      })),
    }));
    const result = await runRecallAnswer({
      query: 'xy',
      userId: 'u1',
      search: manySearch,
      getConvoMap: jest.fn(async (_userId: string, ids: string[]) =>
        Object.fromEntries(ids.map((id) => [id, { title: id, updatedAt: null }])),
      ),
      askModel,
      limit: 10,
    });
    expect(result.status).toBe(200);
    const prompt = (askModel.mock.calls as unknown as Array<[{ user: string }]>)[0][0];
    expect(prompt.user).toContain(`Title ${RECALL_ANSWER_MAX_HITS - 1}`);
    expect(prompt.user).not.toContain(`Title ${RECALL_ANSWER_MAX_HITS}`);
    expect((result.body as { hits: unknown[] }).hits).toHaveLength(RECALL_ANSWER_MAX_HITS);
  });

  it('returns 502 when the model fails and 422 when it returns an empty answer', async () => {
    const failing = await runRecallAnswer({
      ...base,
      query: 'xy',
      userId: 'u1',
      askModel: jest.fn(async () => {
        throw new Error('cf down');
      }),
    });
    expect(failing.status).toBe(502);
    const empty = await runRecallAnswer({
      ...base,
      query: 'xy',
      userId: 'u1',
      askModel: jest.fn(async () => '   '),
    });
    expect(empty.status).toBe(422);
  });

  it('propagates recall search failures without calling the model', async () => {
    const askModel = jest.fn(async () => 'answer');
    const down = await runRecallAnswer({
      query: 'xy',
      userId: 'u1',
      search: jest.fn(async () => {
        throw new Error('down');
      }),
      getConvoMap,
      askModel,
    });
    expect(down.status).toBe(502);
    expect(askModel).not.toHaveBeenCalled();
  });
});
