/* eslint-disable no-nested-ternary */
import { randomUUID } from 'crypto';
import type {
  TDeepResearchCitation,
  TDeepResearchPlan,
  TDeepResearchScope,
  TDeepResearchStatus,
} from 'librechat-data-provider';
import type {
  DeepResearchAskInput,
  DeepResearchEventEmitter,
  DeepResearchPlanInput,
  DeepResearchRunInput,
  DeepResearchRunner,
  DeepResearchRunnerDeps,
  DeepResearchPageReader,
  DeepResearchSearchResult,
} from './types';
import { sanitizeUntrustedContent } from '../protection/promptInjection';
import { DeepResearchUnsupportedError } from './types';
import { resolveResearchTemplate } from './templates';

/** A step reads at most this many sources before synthesis; bounded on purpose. */
const MAX_SOURCES = 8;
/** Page reads in flight per step; bounds fan-out to the scraper/fetch. */
const MAX_PAGE_READ_CONCURRENCY = 3;

async function readSourcePages(
  sources: DeepResearchSearchResult[],
  pageReader: DeepResearchPageReader,
  signal: AbortSignal,
): Promise<DeepResearchSearchResult[]> {
  const results = [...sources];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= results.length) {
        return;
      }
      if (signal.aborted) {
        throw abortError();
      }
      const source = results[index];
      if (!source.url) {
        continue;
      }
      try {
        const page = await pageReader.read(source.url, signal);
        if (page?.text && page.text.trim()) {
          results[index] = {
            ...source,
            ...(source.title ? {} : page.title ? { title: page.title } : {}),
            content: page.text.trim(),
          };
        }
      } catch (caught) {
        if (signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) {
          throw abortError();
        }
        // A failed page read keeps the search snippet for this source.
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(MAX_PAGE_READ_CONCURRENCY, results.length) }, () => worker()),
  );
  return results;
}

const RUNNING_STATUS: TDeepResearchStatus = 'running';

/**
 * The real backend executor for Deep Research. Stateless by design: a run is
 * one SSE stream for a single step (search → read → synthesize), so horizontal
 * scaling does not need shared run state. Search and the LLM arrive through
 * injected providers; with neither wired the runner still completes, emitting
 * an explanatory event and assembling whatever it has, which keeps the flow
 * usable instead of dead-ending when a backend is up but unconfigured.
 */
export function createDeepResearchRunner(deps: DeepResearchRunnerDeps): DeepResearchRunner {
  const { searchProvider, llm, pageReader } = deps;

  async function createPlan(input: DeepResearchPlanInput, signal: AbortSignal) {
    const { topic } = input;
    if (signal.aborted) {
      throw abortError();
    }
    const template = buildTemplatePlan(topic, input.templateId, input.scope);
    if (llm == null) {
      return template;
    }
    try {
      const prompt = [
        'You are a research planner. Break the topic into 3 to 5 sequential research steps.',
        `Topic: ${topic}`,
        'Respond with ONLY a JSON array, no prose and no code fences. Each element is an object with exactly two string fields: "title" (a short step title) and "query" (a web search query for that step).',
        'Order steps so they build on each other: background first, then evidence, then analysis or synthesis last.',
      ].join('\n\n');
      const steps = parsePlanSteps(await llm.complete(prompt, signal));
      if (steps.length === 0) {
        return template;
      }
      return { id: `plan-${randomUUID()}`, topic, steps };
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        throw caught;
      }
      /** A failed planner call degrades to the deterministic template. */
      return template;
    }
  }

  async function runStep(
    input: DeepResearchRunInput,
    signal: AbortSignal,
    emit: DeepResearchEventEmitter,
  ) {
    const { step } = input;

    emit(progress(0.1, 'Searching sources', { code: 'search_started', stepId: step.id }));

    let sources: DeepResearchSearchResult[] = [];
    if (searchProvider == null) {
      emit(
        progress(0.35, 'Web search is not configured for Deep Research', {
          code: 'search_unsupported',
          stepId: step.id,
        }),
      );
    } else {
      try {
        const results = await searchProvider.search(step.query, signal);
        sources = (Array.isArray(results) ? results : []).slice(0, MAX_SOURCES);
        if (pageReader != null && sources.length > 0) {
          sources = await readSourcePages(sources, pageReader, signal);
        }
        emit(
          progress(0.6, `Read ${sources.length} source${sources.length === 1 ? '' : 's'}`, {
            code: 'sources_read',
            stepId: step.id,
          }),
        );
      } catch (caught) {
        if (signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) {
          throw abortError();
        }
        emit(
          progress(0.6, 'Web search failed; continuing without sources', {
            code: 'search_failed',
            stepId: step.id,
          }),
        );
      }
    }

    emit(progress(0.85, 'Synthesizing findings', { code: 'synthesize_started', stepId: step.id }));
    return synthesize(step, sources, signal);
  }

  async function synthesize(
    step: DeepResearchRunInput['step'],
    sources: DeepResearchSearchResult[],
    signal: AbortSignal,
  ) {
    if (llm != null) {
      const prompt = [
        `Research step: ${step.title}`,
        `Question: ${step.query}`,
        ...sources.map((source, index) => {
          const untrusted = sanitizeUntrustedContent(source.content ?? source.snippet ?? '', {
            wrap: true,
            source: 'web',
          });
          return `[${index + 1}] ${source.title}${source.url ? ` (${source.url})` : ''}\n${untrusted}`;
        }),
        'Write a concise summary of the findings for this step.',
      ].join('\n\n');
      return { detail: await llm.complete(prompt, signal), citations: toCitations(sources) };
    }
    return { detail: assembleDetail(step, sources), citations: toCitations(sources) };
  }

  async function buildReport(plan: TDeepResearchPlan, signal: AbortSignal) {
    if (signal.aborted) {
      throw abortError();
    }
    const { citations, stepCitations } = collectReportCitations(plan);
    const sections = plan.steps.map((step, index) => ({
      id: `section-${index + 1}`,
      heading: step.title,
      body: step.detail && step.detail.trim() !== '' ? step.detail : EMPTY_STEP_BODY,
      citations: stepCitations[index],
    }));
    return {
      planId: plan.id,
      title: `Research report: ${plan.topic}`,
      summary: await reportSummary(plan, signal),
      sections,
      citations,
      generatedAt: new Date().toISOString(),
    };
  }

  async function reportSummary(plan: TDeepResearchPlan, signal: AbortSignal): Promise<string> {
    const fallback = `Completed ${plan.steps.length} step${
      plan.steps.length === 1 ? '' : 's'
    } on ${plan.topic}.`;
    if (llm == null) {
      return fallback;
    }
    try {
      const material = plan.steps
        .map((step) => `## ${step.title}\n${(step.detail ?? '').slice(0, 8000)}`)
        .join('\n\n')
        .slice(0, 24000);
      const summary = (
        await llm.complete(
          [
            'Write an executive summary of this research report in three sentences or fewer.',
            'Answer in plain prose, no headings, no lists, no citations.',
            'Material:',
            material,
          ].join('\n\n'),
          signal,
        )
      ).trim();
      return summary || fallback;
    } catch {
      return fallback;
    }
  }

  /**
   * A follow-up answered from the report alone. The report is already the
   * synthesis of every source the run collected, so re-searching here would
   * answer a different question than the one the reader asked.
   */
  async function askReport(input: DeepResearchAskInput, signal: AbortSignal): Promise<string> {
    if (signal.aborted) {
      throw abortError();
    }
    if (llm == null) {
      throw new DeepResearchUnsupportedError(
        'Deep Research has no model configured to answer follow-up questions',
      );
    }
    const context = [
      `Report: ${input.report.title}`,
      input.report.summary,
      ...input.report.sections.map((section) => `## ${section.heading}\n${section.body}`),
    ].join('\n');
    const prompt = [
      'Answer the follow-up question using only the research report below.',
      'If the report does not contain the answer, say so plainly instead of guessing.',
      context,
      `Question: ${input.question}`,
    ].join('\n\n');
    return llm.complete(prompt, signal);
  }

  return { createPlan, runStep, buildReport, askReport };
}

const EMPTY_STEP_BODY = 'This step did not produce a summary.';

/**
 * Steps mint citation ids per step (`citation-1`, `citation-2`, ...), so a
 * multi-step report would otherwise carry duplicate ids. Canonicalize by URL
 * (or title when there is no URL) and re-number globally so report citations
 * and section citations share one stable, unique id space.
 */
function collectReportCitations(plan: TDeepResearchPlan): {
  citations: TDeepResearchCitation[];
  stepCitations: TDeepResearchCitation[][];
} {
  const byKey = new Map<string, TDeepResearchCitation>();
  const stepCitations = plan.steps.map((step) =>
    (step.citations ?? []).map((citation) => {
      const urlKey = citation.url?.trim().toLowerCase();
      const key = urlKey ? `url:${urlKey}` : `title:${citation.title.trim().toLowerCase()}`;
      let canonical = byKey.get(key);
      if (!canonical) {
        canonical = { ...citation, id: `citation-${byKey.size + 1}` };
        byKey.set(key, canonical);
      }
      return canonical;
    }),
  );
  return { citations: Array.from(byKey.values()), stepCitations };
}

/** Bounded plan shape: at least one, at most five steps. */
const PLAN_MIN_STEPS = 1;
const PLAN_MAX_STEPS = 5;

/**
 * Extracts plan steps from the planner LLM's reply. Tolerates code fences and
 * prose around the JSON array; anything not cleanly shaped is dropped, and an
 * empty result sends the caller to the deterministic template.
 */
function parsePlanSteps(raw: string): TDeepResearchPlan['steps'] {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end <= start) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const steps = parsed
    .map((entry) => {
      const shape = entry as { title?: unknown; query?: unknown };
      const title = typeof shape.title === 'string' ? shape.title.trim() : '';
      const query = typeof shape.query === 'string' ? shape.query.trim() : '';
      if (!title || !query) {
        return null;
      }
      return { title: title.slice(0, 500), query: query.slice(0, 4000) };
    })
    .filter((step): step is { title: string; query: string } => step != null)
    .slice(0, PLAN_MAX_STEPS);
  if (steps.length < PLAN_MIN_STEPS) {
    return [];
  }
  return steps.map((step, index) => ({ id: `step-${index + 1}`, ...step }));
}

/** The deterministic fallback plan used when no LLM is wired or parsing fails. */
function buildTemplatePlan(
  topic: string,
  templateId?: string | null,
  scope?: TDeepResearchScope | null,
): TDeepResearchPlan {
  const template = resolveResearchTemplate(templateId);
  const scopeSuffix = scopeClause(scope);
  return {
    id: `plan-${randomUUID()}`,
    topic,
    /**
     * One step per section rather than a fixed background/evidence/synthesis
     * split: the template decides what the report must answer, so the plan has
     * to walk those sections instead of a shape that ignores them.
     */
    steps: template.sections.map((section, index) => ({
      id: `step-${index + 1}`,
      title: section,
      query: `${topic} ${section}${scopeSuffix}`,
    })),
  };
}

/**
 * The scope as a clause appended to every step query. The queries are what the
 * search provider actually receives, so this is the one place the controls have
 * to reach; an absent or default scope appends nothing and the plan is byte-for-
 * byte what it was before the controls existed.
 */
function scopeClause(scope?: TDeepResearchScope | null): string {
  if (!scope) {
    return '';
  }
  const parts: string[] = [];
  if (scope.region && scope.region !== 'global') {
    parts.push(`region: ${scope.region}`);
  }
  if (scope.dateRange === 'year') {
    parts.push('published in the last year');
  } else if (scope.dateRange === 'month') {
    parts.push('published in the last month');
  }
  if (scope.depth && scope.depth !== 'standard') {
    parts.push(`depth: ${scope.depth}`);
  }
  if (scope.language && scope.language !== 'en') {
    parts.push(`answer in language: ${scope.language}`);
  }
  return parts.length > 0 ? ` [${parts.join('; ')}]` : '';
}

function progress(
  value: number,
  detail: string,
  extra: { code: string; stepId?: string },
): Parameters<DeepResearchEventEmitter>[0] {
  return {
    kind: 'progress',
    status: RUNNING_STATUS,
    code: extra.code,
    stepId: extra.stepId,
    detail,
    progress: value,
  };
}

function toCitations(sources: DeepResearchSearchResult[]) {
  return sources.map((source, index) => {
    const snippet = source.snippet ?? source.content?.slice(0, 500);
    return {
      id: `citation-${index + 1}`,
      title: source.title,
      ...(source.url !== undefined ? { url: source.url } : {}),
      ...(snippet !== undefined ? { snippet } : {}),
    };
  });
}

function assembleDetail(
  step: DeepResearchRunInput['step'],
  sources: DeepResearchSearchResult[],
): string {
  if (sources.length === 0) {
    return `No sources were retrievable for "${step.title}" — web search is not configured, so this step could not be researched.`;
  }
  return `Collected ${sources.length} source${sources.length === 1 ? '' : 's'}: ${sources
    .map((source) => source.title)
    .join('; ')}.`;
}

function abortError(): Error {
  const error = new Error('Deep research run aborted');
  error.name = 'AbortError';
  return error;
}
