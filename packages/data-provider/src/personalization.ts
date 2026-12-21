import { z } from 'zod';

/** Built-in response personas. `default` applies no style instructions. */
export const PERSONALIZATION_BUILTIN_STYLE_IDS = [
  'concise',
  'detailed',
  'tutor',
  'friendly',
  'formal',
  'creative',
] as const;

export type PersonalizationBuiltinStyleId = (typeof PERSONALIZATION_BUILTIN_STYLE_IDS)[number];

/** `responseStyle` values accepted by the profile endpoint. */
export const PERSONALIZATION_RESPONSE_STYLE_IDS = [
  'default',
  ...PERSONALIZATION_BUILTIN_STYLE_IDS,
  'custom',
] as const;

export type PersonalizationResponseStyleId = (typeof PERSONALIZATION_RESPONSE_STYLE_IDS)[number];

export const PERSONALIZATION_LIMITS = {
  customInstructions: 4000,
  styleName: 40,
  styleDescription: 160,
  styleInstructions: 2000,
  maxCustomStyles: 10,
  maxSavedInfo: 20,
  savedInfoKey: 80,
  savedInfoValue: 500,
  maxPronunciation: 20,
  pronunciationTerm: 80,
  pronunciationText: 120,
} as const;

export interface PersonalizationBuiltInStyle {
  id: PersonalizationBuiltinStyleId;
  name: string;
  description: string;
  preview: string;
  instructions: string;
}

/** Built-in styles live here so the prompt builder and the picker share one definition. */
export const PERSONALIZATION_BUILTIN_STYLES: readonly PersonalizationBuiltInStyle[] = [
  {
    id: 'concise',
    name: 'Concise',
    description: 'Short, direct answers with no filler.',
    preview: 'Yes — ship it Tuesday. Two risks: the migration and the cache.',
    instructions:
      'Keep responses concise and direct. Prefer short paragraphs and bullet points. Omit filler, repetition, and unnecessary preamble.',
  },
  {
    id: 'detailed',
    name: 'Detailed',
    description: 'Thorough answers with context and examples.',
    preview:
      'There are three trade-offs to weigh: latency, cost, and operational complexity. First…',
    instructions:
      'Provide thorough, well-structured responses. Explain reasoning and include relevant context, examples, and edge cases when helpful.',
  },
  {
    id: 'tutor',
    name: 'Tutor',
    description: 'Step-by-step explanations that check understanding.',
    preview: 'Let’s build it up: first, what does a hash table store? Then we’ll trace a lookup.',
    instructions:
      'Act as a patient tutor. Explain concepts step by step, check understanding, use examples, and encourage the user to ask follow-up questions.',
  },
  {
    id: 'friendly',
    name: 'Friendly',
    description: 'Warm, encouraging, and conversational.',
    preview: 'Great question! Here’s a simple way to think about it — and a quick example.',
    instructions:
      'Use a warm, friendly, and encouraging tone. Be approachable and conversational while staying clear and accurate.',
  },
  {
    id: 'formal',
    name: 'Formal',
    description: 'Professional, precise, and structured.',
    preview: 'Please find the requested summary below. The recommendation is to defer deployment.',
    instructions:
      'Use a formal, professional tone. Be precise, structured, and avoid slang, contractions, and casual phrasing.',
  },
  {
    id: 'creative',
    name: 'Creative',
    description: 'Imaginative ideas and expressive language.',
    preview: 'Picture the launch as a three-act story: the spark, the climb, and the reveal.',
    instructions:
      'Be imaginative and expressive. Offer original ideas, vivid language, and varied approaches while staying relevant and accurate.',
  },
] as const;

export interface PersonalizationSavedInfo {
  key: string;
  value: string;
}

export interface PersonalizationPronunciation {
  term: string;
  pronunciation: string;
}

export interface PersonalizationCustomStyle {
  id: string;
  name: string;
  description?: string;
  instructions: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Public profile shape returned by GET/PUT `/api/personalization/profile`. */
export interface UserPersonalizationProfile {
  customInstructions: string;
  responseStyle: PersonalizationResponseStyleId;
  customStyleId: string | null;
  applyToNewChats: boolean;
  savedInfo: PersonalizationSavedInfo[];
  pronunciation: PersonalizationPronunciation[];
}

export type UserPersonalizationProfileUpdate = Partial<
  Pick<
    UserPersonalizationProfile,
    | 'customInstructions'
    | 'responseStyle'
    | 'customStyleId'
    | 'applyToNewChats'
    | 'savedInfo'
    | 'pronunciation'
  >
>;

export interface PersonalizationStyleList {
  builtIn: PersonalizationBuiltInStyle[];
  custom: PersonalizationCustomStyle[];
}

export interface PersonalizationProfileResponse {
  profile: UserPersonalizationProfile;
  styles: PersonalizationStyleList;
}

export interface PersonalizationStyleResponse {
  style: PersonalizationCustomStyle;
  styles: PersonalizationStyleList;
}

export interface PersonalizationStylesResponse {
  styles: PersonalizationStyleList;
}

export interface PersonalizationPreviewResponse {
  prompt: string;
}

export const personalizationConfigSchema = z
  .object({
    enabled: z.boolean().optional().default(true),
    maxCustomInstructionsLength: z
      .number()
      .int()
      .min(100)
      .max(PERSONALIZATION_LIMITS.customInstructions)
      .optional()
      .default(PERSONALIZATION_LIMITS.customInstructions),
    maxCustomStyles: z
      .number()
      .int()
      .min(0)
      .max(50)
      .optional()
      .default(PERSONALIZATION_LIMITS.maxCustomStyles),
  })
  .strict();

export type PersonalizationConfig = z.infer<typeof personalizationConfigSchema>;

export function isPersonalizationResponseStyleId(
  value: unknown,
): value is PersonalizationResponseStyleId {
  return (
    typeof value === 'string' &&
    (PERSONALIZATION_RESPONSE_STYLE_IDS as readonly string[]).includes(value)
  );
}

export function isPersonalizationBuiltinStyleId(
  value: unknown,
): value is PersonalizationBuiltinStyleId {
  return (
    typeof value === 'string' &&
    (PERSONALIZATION_BUILTIN_STYLE_IDS as readonly string[]).includes(value)
  );
}

export function getBuiltInPersonalizationStyle(
  id: string,
): PersonalizationBuiltInStyle | undefined {
  return PERSONALIZATION_BUILTIN_STYLES.find((style) => style.id === id);
}
