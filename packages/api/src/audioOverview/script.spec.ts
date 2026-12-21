import type { AudioOverviewSourceInput } from './types';
import {
  AUDIO_OVERVIEW_LENGTH_CONFIG,
  buildTemplateAudioOverviewScript,
  generateAudioOverviewScript,
  normalizeAudioOverviewLanguage,
  parseAudioOverviewLlmScript,
} from './script';

const source: AudioOverviewSourceInput = {
  title: 'Quarterly Review',
  documents: [
    {
      title: 'Team notes',
      text: [
        'Revenue grew twenty percent this quarter across every region.',
        'The team shipped three new features for the mobile app.',
        'Customers reported higher satisfaction in the latest survey.',
        'We plan to expand into two new regions next year.',
        'Hiring will focus on support and engineering roles.',
      ].join(' '),
    },
  ],
};

describe('template script generation', () => {
  it('builds a deterministic two-voice script with sources and citations', () => {
    const first = buildTemplateAudioOverviewScript({
      source,
      style: 'conversational',
      length: 'medium',
      language: 'en',
    });
    const second = buildTemplateAudioOverviewScript({
      source,
      style: 'conversational',
      length: 'medium',
      language: 'en',
    });

    expect(first).toEqual(second);
    expect(first.engine).toBe('template');
    expect(first.title).toBe('Quarterly Review');
    expect(first.segments.length).toBeGreaterThanOrEqual(4);
    expect(first.segments.some((segment) => segment.speaker === 'host')).toBe(true);
    expect(first.segments.some((segment) => segment.speaker === 'guest')).toBe(true);
    expect(first.sources).toHaveLength(1);
    expect(first.sources[0]).toMatchObject({ id: 's1', title: 'Team notes' });
    expect(first.sources[0].snippet).toBeTruthy();
    expect(first.segments.some((segment) => segment.citations?.includes('s1'))).toBe(true);
  });

  it('respects length budgets', () => {
    const short = buildTemplateAudioOverviewScript({ source, length: 'short' });
    const long = buildTemplateAudioOverviewScript({ source, length: 'long' });

    expect(short.segments.length).toBeLessThanOrEqual(
      AUDIO_OVERVIEW_LENGTH_CONFIG.short.maxSegments,
    );
    expect(long.segments.length).toBeLessThanOrEqual(AUDIO_OVERVIEW_LENGTH_CONFIG.long.maxSegments);
    expect(long.segments.length).toBeGreaterThanOrEqual(short.segments.length);
  });

  it('applies style and language to the script', () => {
    const hindi = buildTemplateAudioOverviewScript({
      source,
      style: 'debate',
      length: 'short',
      language: 'hi',
    });

    expect(hindi.style).toBe('debate');
    expect(hindi.language).toBe('hi');
    expect(hindi.segments[0].text).toContain('Quarterly Review');
    expect(hindi.segments[0].text).toMatch(/[\u0900-\u097F]/);
  });

  it('bounds oversized sources', () => {
    const huge = {
      title: 'Huge',
      documents: [
        {
          title: 'Long doc',
          text: Array.from({ length: 2000 }, (_v, i) => `Sentence number ${i} is here.`).join(' '),
        },
      ],
    };
    const script = buildTemplateAudioOverviewScript({ source: huge, length: 'long' });
    expect(script.segments.length).toBeLessThanOrEqual(
      AUDIO_OVERVIEW_LENGTH_CONFIG.long.maxSegments,
    );
    for (const segment of script.segments) {
      expect(segment.text.length).toBeLessThanOrEqual(
        AUDIO_OVERVIEW_LENGTH_CONFIG.long.maxCharsPerSegment + 1,
      );
    }
  });
});

describe('normalizeAudioOverviewLanguage', () => {
  it('accepts voice-stack languages and rejects unsupported ones', () => {
    expect(normalizeAudioOverviewLanguage('EN-us')).toBe('en');
    expect(normalizeAudioOverviewLanguage('ta-IN')).toBe('ta');
    expect(normalizeAudioOverviewLanguage(undefined)).toBe('en');
    expect(normalizeAudioOverviewLanguage('ru')).toBeNull();
  });
});

describe('LLM script generation', () => {
  it('parses a valid LLM script and filters unknown citations', async () => {
    const llm = {
      complete: jest.fn().mockResolvedValue(
        JSON.stringify({
          title: 'Revenue Recap',
          description: 'A quick look at the quarter.',
          segments: [
            { speaker: 'host', text: 'Revenue grew twenty percent.', citations: ['s1', 's9'] },
            { speaker: 'guest', text: 'Three features shipped too.', citations: ['s1'] },
            { speaker: 'host', text: 'Customers are happier.', citations: ['s9'] },
          ],
        }),
      ),
    };

    const script = await generateAudioOverviewScript(
      { source, style: 'news', length: 'short', language: 'en' },
      { llm },
    );

    expect(script.engine).toBe('llm');
    expect(script.title).toBe('Revenue Recap');
    expect(script.segments).toHaveLength(3);
    expect(script.segments[0].citations).toEqual(['s1']);
    expect(script.segments[2].citations).toBeUndefined();
    expect(llm.complete).toHaveBeenCalledTimes(1);
    expect(llm.complete.mock.calls[0][0]).toContain('Style: news');
  });

  it('normalizes a single-speaker LLM reply into two alternating voices', () => {
    const parsed = parseAudioOverviewLlmScript(
      JSON.stringify({
        title: 'Solo',
        segments: [
          { speaker: 'host', text: 'First line about the quarter.' },
          { speaker: 'host', text: 'Second line about the quarter.' },
        ],
      }),
      {
        sources: [{ id: 's1', title: 'Notes' }],
        fallbackTitle: 'Fallback',
        style: 'conversational',
        length: 'short',
        language: 'en',
      },
    );

    expect(parsed?.segments.map((segment) => segment.speaker)).toEqual(['host', 'guest']);
  });

  it('falls back to the template when the LLM throws or returns garbage', async () => {
    const throwing = {
      complete: jest.fn().mockRejectedValue(new Error('upstream down')),
    };
    const fromError = await generateAudioOverviewScript({ source }, { llm: throwing });
    expect(fromError.engine).toBe('template');
    expect(fromError.segments.length).toBeGreaterThan(0);

    const garbage = { complete: jest.fn().mockResolvedValue('not json at all') };
    const fromGarbage = await generateAudioOverviewScript({ source }, { llm: garbage });
    expect(fromGarbage.engine).toBe('template');
  });

  it('falls back to the template when no LLM is configured', async () => {
    const script = await generateAudioOverviewScript({ source });
    expect(script.engine).toBe('template');
    expect(script.segments.length).toBeGreaterThan(0);
  });

  it('rejects empty source material', async () => {
    await expect(
      generateAudioOverviewScript({ source: { title: 'Empty', documents: [] } }),
    ).rejects.toThrow(/empty/i);
  });
});
