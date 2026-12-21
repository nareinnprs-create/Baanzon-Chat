import {
  PERSONALIZATION_LIMITS,
  isPersonalizationResponseStyleId,
  isPersonalizationBuiltinStyleId,
} from 'librechat-data-provider';
import type {
  PersonalizationConfig,
  PersonalizationCustomStyle,
  PersonalizationPronunciation,
  PersonalizationResponseStyleId,
  PersonalizationSavedInfo,
  UserPersonalizationProfile,
} from 'librechat-data-provider';
import type {
  NormalizedPersonalization,
  PersonalizationLimits,
  PersonalizationStorageProfile,
  PersonalizationStorageUpdate,
  PersonalizationValidationResult,
} from './types';

export const STYLE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const PROFILE_FIELDS = new Set([
  'customInstructions',
  'responseStyle',
  'customStyleId',
  'applyToNewChats',
  'savedInfo',
  'pronunciation',
]);

const STYLE_FIELDS = new Set(['name', 'description', 'instructions']);

export const DEFAULT_PERSONALIZATION_PROFILE: UserPersonalizationProfile = {
  customInstructions: '',
  responseStyle: 'default',
  customStyleId: null,
  applyToNewChats: true,
  savedInfo: [],
  pronunciation: [],
};

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimmedString(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

function toIsoString(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return value;
  }
  return undefined;
}

export function resolvePersonalizationLimits(
  config?: Partial<PersonalizationConfig>,
): PersonalizationLimits {
  const maxCustomInstructionsLength =
    typeof config?.maxCustomInstructionsLength === 'number' &&
    Number.isFinite(config.maxCustomInstructionsLength) &&
    config.maxCustomInstructionsLength >= 100
      ? Math.floor(config.maxCustomInstructionsLength)
      : PERSONALIZATION_LIMITS.customInstructions;
  const maxCustomStyles =
    typeof config?.maxCustomStyles === 'number' &&
    Number.isFinite(config.maxCustomStyles) &&
    config.maxCustomStyles >= 0
      ? Math.floor(config.maxCustomStyles)
      : PERSONALIZATION_LIMITS.maxCustomStyles;
  return { maxCustomInstructionsLength, maxCustomStyles };
}

function normalizeCustomStyle(raw: unknown): PersonalizationCustomStyle | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const id = trimmedString(raw.id);
  const name = trimmedString(raw.name);
  const instructions = trimmedString(raw.instructions);
  if (!id || !STYLE_ID_PATTERN.test(id) || !name || !instructions) {
    return null;
  }
  const style: PersonalizationCustomStyle = {
    id,
    name: name.slice(0, PERSONALIZATION_LIMITS.styleName),
    instructions: instructions.slice(0, PERSONALIZATION_LIMITS.styleInstructions),
  };
  const description = trimmedString(raw.description);
  if (description) {
    style.description = description.slice(0, PERSONALIZATION_LIMITS.styleDescription);
  }
  const createdAt = toIsoString(raw.createdAt);
  if (createdAt) {
    style.createdAt = createdAt;
  }
  const updatedAt = toIsoString(raw.updatedAt);
  if (updatedAt) {
    style.updatedAt = updatedAt;
  }
  return style;
}

function normalizeCustomStyles(raw: unknown): PersonalizationCustomStyle[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const styles: PersonalizationCustomStyle[] = [];
  for (const entry of raw) {
    const style = normalizeCustomStyle(entry);
    if (!style || seen.has(style.id)) {
      continue;
    }
    seen.add(style.id);
    styles.push(style);
  }
  return styles;
}

function normalizeSavedInfo(raw: unknown): PersonalizationSavedInfo[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const entries: PersonalizationSavedInfo[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isPlainRecord(item)) {
      continue;
    }
    const key = trimmedString(item.key)?.slice(0, PERSONALIZATION_LIMITS.savedInfoKey);
    const value = trimmedString(item.value)?.slice(0, PERSONALIZATION_LIMITS.savedInfoValue);
    if (!key || !value) {
      continue;
    }
    const normalizedKey = key.toLowerCase();
    if (seen.has(normalizedKey)) {
      continue;
    }
    seen.add(normalizedKey);
    entries.push({ key, value });
    if (entries.length >= PERSONALIZATION_LIMITS.maxSavedInfo) {
      break;
    }
  }
  return entries;
}

function normalizePronunciation(raw: unknown): PersonalizationPronunciation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const entries: PersonalizationPronunciation[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isPlainRecord(item)) {
      continue;
    }
    const term = trimmedString(item.term)?.slice(0, PERSONALIZATION_LIMITS.pronunciationTerm);
    const pronunciation = trimmedString(item.pronunciation)?.slice(
      0,
      PERSONALIZATION_LIMITS.pronunciationText,
    );
    if (!term || !pronunciation) {
      continue;
    }
    const normalizedTerm = term.toLowerCase();
    if (seen.has(normalizedTerm)) {
      continue;
    }
    seen.add(normalizedTerm);
    entries.push({ term, pronunciation });
    if (entries.length >= PERSONALIZATION_LIMITS.maxPronunciation) {
      break;
    }
  }
  return entries;
}

/** Turns a stored user.personalization object into the public profile and style list. */
export function normalizePersonalization(
  raw?: PersonalizationStorageProfile | null,
): NormalizedPersonalization {
  const source = raw ?? {};
  const customStyles = normalizeCustomStyles(source.customStyles);
  let responseStyle: PersonalizationResponseStyleId = isPersonalizationResponseStyleId(
    source.responseStyle,
  )
    ? source.responseStyle
    : 'default';
  let customStyleId = trimmedString(source.customStyleId) || null;
  if (responseStyle === 'custom') {
    if (!customStyleId || !customStyles.some((style) => style.id === customStyleId)) {
      responseStyle = 'default';
      customStyleId = null;
    }
  } else {
    customStyleId = null;
  }

  const customInstructions =
    typeof source.customInstructions === 'string'
      ? source.customInstructions.trim().slice(0, PERSONALIZATION_LIMITS.customInstructions)
      : '';

  return {
    profile: {
      customInstructions,
      responseStyle,
      customStyleId,
      applyToNewChats: source.applyToNewChats !== false,
      savedInfo: normalizeSavedInfo(source.savedInfo),
      pronunciation: normalizePronunciation(source.pronunciation),
    },
    customStyles,
  };
}

export function validateSavedInfoInput(
  value: unknown,
): PersonalizationValidationResult<PersonalizationSavedInfo[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_SAVED_INFO',
        message: 'savedInfo must be an array',
        field: 'savedInfo',
      },
    };
  }
  if (value.length > PERSONALIZATION_LIMITS.maxSavedInfo) {
    return {
      ok: false,
      error: {
        code: 'TOO_MANY_SAVED_INFO',
        message: `savedInfo may contain at most ${PERSONALIZATION_LIMITS.maxSavedInfo} entries`,
        field: 'savedInfo',
      },
    };
  }
  const entries: PersonalizationSavedInfo[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isPlainRecord(item)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_SAVED_INFO',
          message: 'Each savedInfo entry must be an object',
          field: 'savedInfo',
        },
      };
    }
    const key = trimmedString(item.key);
    const entryValue = trimmedString(item.value);
    if (!key || key.length > PERSONALIZATION_LIMITS.savedInfoKey) {
      return {
        ok: false,
        error: {
          code: 'INVALID_SAVED_INFO_KEY',
          message: `Each savedInfo key must be 1-${PERSONALIZATION_LIMITS.savedInfoKey} characters`,
          field: 'savedInfo',
        },
      };
    }
    if (!entryValue || entryValue.length > PERSONALIZATION_LIMITS.savedInfoValue) {
      return {
        ok: false,
        error: {
          code: 'INVALID_SAVED_INFO_VALUE',
          message: `Each savedInfo value must be 1-${PERSONALIZATION_LIMITS.savedInfoValue} characters`,
          field: 'savedInfo',
        },
      };
    }
    const normalizedKey = key.toLowerCase();
    if (seen.has(normalizedKey)) {
      return {
        ok: false,
        error: {
          code: 'DUPLICATE_SAVED_INFO_KEY',
          message: `Duplicate savedInfo key: ${key}`,
          field: 'savedInfo',
        },
      };
    }
    seen.add(normalizedKey);
    entries.push({ key, value: entryValue });
  }
  return { ok: true, value: entries };
}

export function validatePronunciationInput(
  value: unknown,
): PersonalizationValidationResult<PersonalizationPronunciation[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_PRONUNCIATION',
        message: 'pronunciation must be an array',
        field: 'pronunciation',
      },
    };
  }
  if (value.length > PERSONALIZATION_LIMITS.maxPronunciation) {
    return {
      ok: false,
      error: {
        code: 'TOO_MANY_PRONUNCIATIONS',
        message: `pronunciation may contain at most ${PERSONALIZATION_LIMITS.maxPronunciation} entries`,
        field: 'pronunciation',
      },
    };
  }
  const entries: PersonalizationPronunciation[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isPlainRecord(item)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_PRONUNCIATION',
          message: 'Each pronunciation entry must be an object',
          field: 'pronunciation',
        },
      };
    }
    const term = trimmedString(item.term);
    const pronunciation = trimmedString(item.pronunciation);
    if (!term || term.length > PERSONALIZATION_LIMITS.pronunciationTerm) {
      return {
        ok: false,
        error: {
          code: 'INVALID_PRONUNCIATION_TERM',
          message: `Each pronunciation term must be 1-${PERSONALIZATION_LIMITS.pronunciationTerm} characters`,
          field: 'pronunciation',
        },
      };
    }
    if (!pronunciation || pronunciation.length > PERSONALIZATION_LIMITS.pronunciationText) {
      return {
        ok: false,
        error: {
          code: 'INVALID_PRONUNCIATION_TEXT',
          message: `Each pronunciation must be 1-${PERSONALIZATION_LIMITS.pronunciationText} characters`,
          field: 'pronunciation',
        },
      };
    }
    const normalizedTerm = term.toLowerCase();
    if (seen.has(normalizedTerm)) {
      return {
        ok: false,
        error: {
          code: 'DUPLICATE_PRONUNCIATION_TERM',
          message: `Duplicate pronunciation term: ${term}`,
          field: 'pronunciation',
        },
      };
    }
    seen.add(normalizedTerm);
    entries.push({ term, pronunciation });
  }
  return { ok: true, value: entries };
}

export interface ValidateProfileOptions {
  customStyles: PersonalizationCustomStyle[];
  limits: PersonalizationLimits;
  currentProfile?: UserPersonalizationProfile;
}

/** Validates a PUT /profile body; every field is optional so callers can save one section. */
export function validateProfileUpdate(
  input: unknown,
  options: ValidateProfileOptions,
): PersonalizationValidationResult<PersonalizationStorageUpdate> {
  if (!isPlainRecord(input)) {
    return {
      ok: false,
      error: { code: 'INVALID_BODY', message: 'Request body must be an object' },
    };
  }
  for (const key of Object.keys(input)) {
    if (!PROFILE_FIELDS.has(key)) {
      return {
        ok: false,
        error: { code: 'UNKNOWN_FIELD', message: `Unknown field: ${key}`, field: key },
      };
    }
  }

  const patch: PersonalizationStorageUpdate = {};
  const current = options.currentProfile ?? DEFAULT_PERSONALIZATION_PROFILE;

  if (input.customInstructions !== undefined) {
    if (typeof input.customInstructions !== 'string') {
      return {
        ok: false,
        error: {
          code: 'INVALID_CUSTOM_INSTRUCTIONS',
          message: 'customInstructions must be a string',
          field: 'customInstructions',
        },
      };
    }
    const trimmed = input.customInstructions.trim();
    if (trimmed.length > options.limits.maxCustomInstructionsLength) {
      return {
        ok: false,
        error: {
          code: 'CUSTOM_INSTRUCTIONS_TOO_LONG',
          message: `customInstructions must be at most ${options.limits.maxCustomInstructionsLength} characters`,
          field: 'customInstructions',
        },
      };
    }
    patch.customInstructions = trimmed;
  }

  if (input.responseStyle !== undefined) {
    if (!isPersonalizationResponseStyleId(input.responseStyle)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_RESPONSE_STYLE',
          message: 'responseStyle is not a supported style',
          field: 'responseStyle',
        },
      };
    }
    patch.responseStyle = input.responseStyle;
  }

  const effectiveResponseStyle = patch.responseStyle ?? current.responseStyle;

  if (input.customStyleId !== undefined) {
    if (input.customStyleId !== null && typeof input.customStyleId !== 'string') {
      return {
        ok: false,
        error: {
          code: 'INVALID_CUSTOM_STYLE_ID',
          message: 'customStyleId must be a string or null',
          field: 'customStyleId',
        },
      };
    }
    const candidate = typeof input.customStyleId === 'string' ? input.customStyleId.trim() : '';
    if (effectiveResponseStyle !== 'custom') {
      if (candidate !== '') {
        return {
          ok: false,
          error: {
            code: 'CUSTOM_STYLE_REQUIRES_CUSTOM_RESPONSE_STYLE',
            message: 'customStyleId can only be set when responseStyle is custom',
            field: 'customStyleId',
          },
        };
      }
      patch.customStyleId = null;
    } else if (candidate === '') {
      return {
        ok: false,
        error: {
          code: 'INVALID_CUSTOM_STYLE_ID',
          message: 'A custom style must be selected when responseStyle is custom',
          field: 'customStyleId',
        },
      };
    } else {
      patch.customStyleId = candidate;
    }
  } else if (patch.responseStyle !== undefined) {
    if (patch.responseStyle === 'custom') {
      patch.customStyleId = current.responseStyle === 'custom' ? current.customStyleId : null;
    } else {
      patch.customStyleId = null;
    }
  }

  if (effectiveResponseStyle === 'custom') {
    const candidate =
      patch.customStyleId !== undefined ? patch.customStyleId : current.customStyleId;
    if (!candidate || !options.customStyles.some((style) => style.id === candidate)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CUSTOM_STYLE_ID',
          message: 'Select an existing custom style',
          field: 'customStyleId',
        },
      };
    }
  } else if (patch.customStyleId !== undefined && patch.customStyleId !== null) {
    return {
      ok: false,
      error: {
        code: 'CUSTOM_STYLE_REQUIRES_CUSTOM_RESPONSE_STYLE',
        message: 'customStyleId can only be set when responseStyle is custom',
        field: 'customStyleId',
      },
    };
  }

  if (input.applyToNewChats !== undefined) {
    if (typeof input.applyToNewChats !== 'boolean') {
      return {
        ok: false,
        error: {
          code: 'INVALID_APPLY_TO_NEW_CHATS',
          message: 'applyToNewChats must be a boolean',
          field: 'applyToNewChats',
        },
      };
    }
    patch.applyToNewChats = input.applyToNewChats;
  }

  if (input.savedInfo !== undefined) {
    const savedInfo = validateSavedInfoInput(input.savedInfo);
    if (!savedInfo.ok) {
      return savedInfo;
    }
    patch.savedInfo = savedInfo.value;
  }

  if (input.pronunciation !== undefined) {
    const pronunciation = validatePronunciationInput(input.pronunciation);
    if (!pronunciation.ok) {
      return pronunciation;
    }
    patch.pronunciation = pronunciation.value;
  }

  return { ok: true, value: patch };
}

export interface StyleInput {
  name?: string;
  description?: string;
  instructions?: string;
}

export interface ValidateStyleOptions {
  partial?: boolean;
}

export function validateStyleInput(
  input: unknown,
  options: ValidateStyleOptions = {},
): PersonalizationValidationResult<StyleInput> {
  if (!isPlainRecord(input)) {
    return {
      ok: false,
      error: { code: 'INVALID_BODY', message: 'Request body must be an object' },
    };
  }
  for (const key of Object.keys(input)) {
    if (!STYLE_FIELDS.has(key)) {
      return {
        ok: false,
        error: { code: 'UNKNOWN_FIELD', message: `Unknown field: ${key}`, field: key },
      };
    }
  }
  const result: StyleInput = {};
  let hasAnyField = false;

  if (input.name !== undefined) {
    if (typeof input.name !== 'string') {
      return {
        ok: false,
        error: { code: 'INVALID_STYLE_NAME', message: 'name must be a string', field: 'name' },
      };
    }
    const name = input.name.trim();
    if (name.length === 0 || name.length > PERSONALIZATION_LIMITS.styleName) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_NAME',
          message: `name must be 1-${PERSONALIZATION_LIMITS.styleName} characters`,
          field: 'name',
        },
      };
    }
    result.name = name;
    hasAnyField = true;
  }

  if (input.description !== undefined) {
    if (typeof input.description !== 'string') {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_DESCRIPTION',
          message: 'description must be a string',
          field: 'description',
        },
      };
    }
    const description = input.description.trim();
    if (description.length > PERSONALIZATION_LIMITS.styleDescription) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_DESCRIPTION',
          message: `description must be at most ${PERSONALIZATION_LIMITS.styleDescription} characters`,
          field: 'description',
        },
      };
    }
    result.description = description;
    hasAnyField = true;
  }

  if (input.instructions !== undefined) {
    if (typeof input.instructions !== 'string') {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_INSTRUCTIONS',
          message: 'instructions must be a string',
          field: 'instructions',
        },
      };
    }
    const instructions = input.instructions.trim();
    if (
      instructions.length === 0 ||
      instructions.length > PERSONALIZATION_LIMITS.styleInstructions
    ) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_INSTRUCTIONS',
          message: `instructions must be 1-${PERSONALIZATION_LIMITS.styleInstructions} characters`,
          field: 'instructions',
        },
      };
    }
    result.instructions = instructions;
    hasAnyField = true;
  }

  if (!options.partial) {
    if (result.name === undefined) {
      return {
        ok: false,
        error: { code: 'INVALID_STYLE_NAME', message: 'name is required', field: 'name' },
      };
    }
    if (result.instructions === undefined) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STYLE_INSTRUCTIONS',
          message: 'instructions are required',
          field: 'instructions',
        },
      };
    }
  } else if (!hasAnyField) {
    return {
      ok: false,
      error: { code: 'EMPTY_STYLE_UPDATE', message: 'At least one style field is required' },
    };
  }

  return { ok: true, value: result };
}

export function isBuiltInStyleId(id: string): boolean {
  return isPersonalizationBuiltinStyleId(id);
}

export function findStyleNameConflict(
  styles: PersonalizationCustomStyle[],
  name: string,
  excludeId?: string,
): boolean {
  const normalized = name.trim().toLowerCase();
  return styles.some(
    (style) => style.id !== excludeId && style.name.trim().toLowerCase() === normalized,
  );
}

export function createCustomStyleRecord(
  input: Required<Pick<StyleInput, 'name' | 'instructions'>> & Pick<StyleInput, 'description'>,
  id: string,
  now: string,
): PersonalizationCustomStyle {
  return {
    id,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    instructions: input.instructions,
    createdAt: now,
    updatedAt: now,
  };
}
