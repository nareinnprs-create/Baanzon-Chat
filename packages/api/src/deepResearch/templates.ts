/**
 * Research templates.
 *
 * A template is not a prompt prefix: it fixes the sections a report must answer,
 * so the reader can compare two reports on the same question and find the same
 * things in the same order. The guidance shapes how each section is researched
 * rather than what the final prose sounds like.
 */
export type ResearchTemplateId = 'market' | 'competitor' | 'academic' | 'policy';

export interface ResearchTemplate {
  id: ResearchTemplateId;
  label: string;
  description: string;
  /** Sections the report must contain, in order. */
  sections: string[];
  /** How to research and what to insist on for this template. */
  guidance: string;
}

export const RESEARCH_TEMPLATES: Record<ResearchTemplateId, ResearchTemplate> = {
  market: {
    id: 'market',
    label: 'Market',
    description: 'Size, segments, growth and the forces shaping a market.',
    sections: [
      'Market definition and scope',
      'Size and growth',
      'Segments and buyers',
      'Pricing and willingness to pay',
      'Drivers and headwinds',
      'Outlook and open questions',
    ],
    guidance:
      'Separate measured figures from estimates and say which is which. Give the year and currency of every number. Where sources disagree, report the range rather than picking one. Name the geography explicitly - a market size without one is not a size.',
  },
  competitor: {
    id: 'competitor',
    label: 'Competitor',
    description: 'Who else solves this, how they differ, and where the gaps are.',
    sections: [
      'Competitor set and why they qualify',
      'Positioning and target customer',
      'Product and capability comparison',
      'Pricing and packaging',
      'Strengths and weaknesses',
      'Gaps and differentiation',
    ],
    guidance:
      'Compare on the same dimensions for every competitor; a table with blanks is more honest than prose that covers only the easy ones. Cite the competitor\u2019s own material for claims about them. Do not infer pricing that is not published.',
  },
  academic: {
    id: 'academic',
    label: 'Academic',
    description: 'What the literature establishes, disputes, and has not tested.',
    sections: [
      'Question and scope',
      'Established findings',
      'Methods and evidence quality',
      'Disagreements and limitations',
      'Gaps',
      'References',
    ],
    guidance:
      'Prefer primary sources and peer-reviewed work; label preprints as such. Report effect sizes and sample sizes where given. Distinguish "not studied" from "studied and found null". Never present a single study as consensus.',
  },
  policy: {
    id: 'policy',
    label: 'Policy',
    description: 'The rules, who they bind, and what changes are in motion.',
    sections: [
      'Instruments and jurisdiction',
      'Who is bound and how',
      'Obligations and penalties',
      'Enforcement in practice',
      'Pending changes',
      'Compliance implications',
    ],
    guidance:
      'Cite the instrument itself (act, rule, circular) and its date, not a summary of it. State the jurisdiction and whether the rule is in force, draft, or lapsed. Distinguish what the text requires from what regulators have said about it.',
  },
};

export const RESEARCH_TEMPLATE_IDS = Object.keys(RESEARCH_TEMPLATES) as ResearchTemplateId[];

/** Unknown or missing ids fall back to the market template rather than failing. */
export function resolveResearchTemplate(id?: string | null): ResearchTemplate {
  if (id && (RESEARCH_TEMPLATE_IDS as string[]).includes(id)) {
    return RESEARCH_TEMPLATES[id as ResearchTemplateId];
  }
  return RESEARCH_TEMPLATES.market;
}

/**
 * The brief handed to the planner: the question, the sections it must answer,
 * and the evidence rules for this template.
 */
export function composeResearchBrief({
  topic,
  templateId,
}: {
  topic: string;
  templateId?: string | null;
}): string {
  const template = resolveResearchTemplate(templateId);
  const sections = template.sections.map((section, index) => `${index + 1}. ${section}`).join('\n');

  return [
    `Research question: ${topic.trim()}`,
    '',
    `Report type: ${template.label} - ${template.description}`,
    '',
    'The report must answer these sections, in this order:',
    sections,
    '',
    'Evidence rules:',
    template.guidance,
    '',
    'Cite a source for every factual claim. If a section cannot be answered from sources, say so and explain what is missing rather than filling it.',
  ].join('\n');
}
