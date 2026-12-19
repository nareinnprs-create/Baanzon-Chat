import type { DeepResearchEmittedEvent } from './types';
import { createDeepResearchRunner } from './executor';

function abortError(): Error {
  const error = new Error('Deep research run aborted');
  error.name = 'AbortError';
  return error;
}

describe('deep research executor search handling', () => {
  it('emits search_failed and continues when the search provider throws', async () => {
    const runner = createDeepResearchRunner({
      searchProvider: {
        search: jest.fn().mockRejectedValue(new Error('search exploded')),
      },
    });
    const events: DeepResearchEmittedEvent[] = [];

    const result = await runner.runStep(
      {
        topic: 'fusion',
        step: { id: 'step-1', title: 'Background', query: 'fusion background' },
      },
      new AbortController().signal,
      (event) => events.push(event),
    );

    expect(events.map((event) => event.code)).toEqual([
      'search_started',
      'search_failed',
      'synthesize_started',
    ]);
    expect(events[1]).toMatchObject({
      kind: 'progress',
      stepId: 'step-1',
      progress: 0.6,
      detail: 'Web search failed; continuing without sources',
    });
    expect(result.citations).toEqual([]);
    expect(result.detail).toContain('No sources were retrievable');
  });

  it('still synthesizes from the LLM after a search failure', async () => {
    const complete = jest.fn().mockResolvedValue('Findings without sources');
    const runner = createDeepResearchRunner({
      searchProvider: {
        search: jest.fn().mockRejectedValue(new Error('search exploded')),
      },
      llm: { complete },
    });
    const events: DeepResearchEmittedEvent[] = [];

    const result = await runner.runStep(
      {
        topic: 'fusion',
        step: { id: 'step-1', title: 'Background', query: 'fusion background' },
      },
      new AbortController().signal,
      (event) => events.push(event),
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(result.detail).toBe('Findings without sources');
    expect(events.map((event) => event.code)).toEqual([
      'search_started',
      'search_failed',
      'synthesize_started',
    ]);
  });

  it('rethrows AbortError instead of degrading when the run is aborted', async () => {
    const runner = createDeepResearchRunner({
      searchProvider: {
        search: jest.fn().mockRejectedValue(abortError()),
      },
    });

    await expect(
      runner.runStep(
        {
          topic: 'fusion',
          step: { id: 'step-1', title: 'Background', query: 'fusion background' },
        },
        new AbortController().signal,
        () => undefined,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('caps search results at 8 sources', async () => {
    const search = jest.fn().mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => ({
        title: `Source ${index}`,
        url: `https://example.com/${index}`,
      })),
    );
    const runner = createDeepResearchRunner({ searchProvider: { search } });
    const events: DeepResearchEmittedEvent[] = [];

    const result = await runner.runStep(
      {
        topic: 'fusion',
        step: { id: 'step-1', title: 'Background', query: 'fusion background' },
      },
      new AbortController().signal,
      (event) => events.push(event),
    );

    expect(result.citations).toHaveLength(8);
    expect(events.find((event) => event.code === 'sources_read')?.detail).toBe('Read 8 sources');
  });
});
