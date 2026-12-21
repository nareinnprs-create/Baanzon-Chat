import { PERSONALIZATION_LIMITS, PERSONALIZATION_BUILTIN_STYLES } from 'librechat-data-provider';
import {
  findStyleNameConflict,
  normalizePersonalization,
  resolvePersonalizationLimits,
  validateProfileUpdate,
  validatePronunciationInput,
  validateSavedInfoInput,
  validateStyleInput,
} from './profile';
import { DEFAULT_PERSONALIZATION_PROFILE } from './profile';

const limits = resolvePersonalizationLimits();
const customStyle = {
  id: 'style_1',
  name: 'Editor',
  instructions: 'Edit for clarity.',
};

describe('normalizePersonalization', () => {
  it('returns defaults for an empty stored object', () => {
    expect(normalizePersonalization({})).toEqual({
      profile: DEFAULT_PERSONALIZATION_PROFILE,
      customStyles: [],
    });
    expect(normalizePersonalization(null).profile).toEqual(DEFAULT_PERSONALIZATION_PROFILE);
  });

  it('keeps valid fields and normalizes stored custom styles', () => {
    const normalized = normalizePersonalization({
      customInstructions: '  Be brief.  ',
      responseStyle: 'custom',
      customStyleId: 'style_1',
      applyToNewChats: false,
      savedInfo: [{ key: ' Role ', value: ' Engineer ' }],
      pronunciation: [{ term: ' Baanzon ', pronunciation: ' bahn-zone ' }],
      customStyles: [
        {
          ...customStyle,
          createdAt: new Date('2026-12-20T00:00:00.000Z'),
        },
      ],
    });

    expect(normalized.profile).toEqual({
      customInstructions: 'Be brief.',
      responseStyle: 'custom',
      customStyleId: 'style_1',
      applyToNewChats: false,
      savedInfo: [{ key: 'Role', value: 'Engineer' }],
      pronunciation: [{ term: 'Baanzon', pronunciation: 'bahn-zone' }],
    });
    expect(normalized.customStyles[0]).toMatchObject({
      id: 'style_1',
      name: 'Editor',
      instructions: 'Edit for clarity.',
      createdAt: '2026-12-20T00:00:00.000Z',
    });
  });

  it('falls back to the default style when a custom selection is missing', () => {
    const normalized = normalizePersonalization({
      responseStyle: 'custom',
      customStyleId: 'missing',
      customStyles: [customStyle],
    });
    expect(normalized.profile.responseStyle).toBe('default');
    expect(normalized.profile.customStyleId).toBeNull();
  });

  it('clears customStyleId for built-in styles and ignores malformed entries', () => {
    const normalized = normalizePersonalization({
      responseStyle: 'concise',
      customStyleId: 'style_1',
      customStyles: [customStyle, { id: 'bad id!', name: 'x', instructions: 'y' }],
      savedInfo: [
        { key: '', value: 'x' },
        { key: 'Role', value: 'Engineer' },
      ],
    });
    expect(normalized.profile.responseStyle).toBe('concise');
    expect(normalized.profile.customStyleId).toBeNull();
    expect(normalized.customStyles).toHaveLength(1);
    expect(normalized.profile.savedInfo).toEqual([{ key: 'Role', value: 'Engineer' }]);
  });
});

describe('resolvePersonalizationLimits', () => {
  it('uses defaults when config is absent or invalid', () => {
    expect(resolvePersonalizationLimits()).toEqual({
      maxCustomInstructionsLength: PERSONALIZATION_LIMITS.customInstructions,
      maxCustomStyles: PERSONALIZATION_LIMITS.maxCustomStyles,
    });
    expect(
      resolvePersonalizationLimits({ maxCustomInstructionsLength: 5, maxCustomStyles: -1 }),
    ).toEqual({
      maxCustomInstructionsLength: PERSONALIZATION_LIMITS.customInstructions,
      maxCustomStyles: PERSONALIZATION_LIMITS.maxCustomStyles,
    });
  });

  it('honors configured limits', () => {
    expect(
      resolvePersonalizationLimits({ maxCustomInstructionsLength: 500, maxCustomStyles: 3 }),
    ).toEqual({ maxCustomInstructionsLength: 500, maxCustomStyles: 3 });
  });
});

describe('validateProfileUpdate', () => {
  const baseOptions = {
    customStyles: [customStyle],
    limits,
    currentProfile: { ...DEFAULT_PERSONALIZATION_PROFILE, customStyleId: null },
  };

  it('accepts a full valid profile', () => {
    const result = validateProfileUpdate(
      {
        customInstructions: '  Use metric units. ',
        responseStyle: 'tutor',
        applyToNewChats: false,
        savedInfo: [{ key: 'Time zone', value: 'IST' }],
        pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
      },
      baseOptions,
    );
    expect(result).toEqual({
      ok: true,
      value: {
        customInstructions: 'Use metric units.',
        responseStyle: 'tutor',
        customStyleId: null,
        applyToNewChats: false,
        savedInfo: [{ key: 'Time zone', value: 'IST' }],
        pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
      },
    });
  });

  it('rejects non-object bodies and unknown fields', () => {
    expect(validateProfileUpdate(null, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_BODY' },
    });
    expect(validateProfileUpdate([], baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_BODY' },
    });
    expect(validateProfileUpdate({ userId: 'someone-else' }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'UNKNOWN_FIELD', field: 'userId' },
    });
  });

  it('enforces the configured custom instructions limit', () => {
    const result = validateProfileUpdate(
      { customInstructions: 'x'.repeat(101) },
      { ...baseOptions, limits: { ...limits, maxCustomInstructionsLength: 100 } },
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'CUSTOM_INSTRUCTIONS_TOO_LONG' },
    });
    expect(
      validateProfileUpdate(
        { customInstructions: 'x'.repeat(100) },
        { ...baseOptions, limits: { ...limits, maxCustomInstructionsLength: 100 } },
      ).ok,
    ).toBe(true);
  });

  it('requires an existing custom style for responseStyle custom', () => {
    expect(
      validateProfileUpdate({ responseStyle: 'custom', customStyleId: 'missing' }, baseOptions),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_CUSTOM_STYLE_ID' } });
    expect(
      validateProfileUpdate({ responseStyle: 'custom', customStyleId: 'style_1' }, baseOptions),
    ).toEqual({
      ok: true,
      value: { responseStyle: 'custom', customStyleId: 'style_1' },
    });
  });

  it('keeps the current custom style when only switching to custom', () => {
    const result = validateProfileUpdate(
      { responseStyle: 'custom' },
      {
        ...baseOptions,
        currentProfile: {
          ...DEFAULT_PERSONALIZATION_PROFILE,
          responseStyle: 'custom',
          customStyleId: 'style_1',
        },
      },
    );
    expect(result).toEqual({
      ok: true,
      value: { responseStyle: 'custom', customStyleId: 'style_1' },
    });
  });

  it('clears customStyleId when switching to a built-in style and rejects stray ids', () => {
    expect(validateProfileUpdate({ responseStyle: 'concise' }, baseOptions)).toEqual({
      ok: true,
      value: { responseStyle: 'concise', customStyleId: null },
    });
    expect(validateProfileUpdate({ customStyleId: 'style_1' }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'CUSTOM_STYLE_REQUIRES_CUSTOM_RESPONSE_STYLE' },
    });
  });

  it('rejects invalid scalar values', () => {
    expect(validateProfileUpdate({ responseStyle: 'pirate' }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_RESPONSE_STYLE' },
    });
    expect(validateProfileUpdate({ applyToNewChats: 'yes' }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_APPLY_TO_NEW_CHATS' },
    });
    expect(validateProfileUpdate({ customInstructions: 42 }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_CUSTOM_INSTRUCTIONS' },
    });
  });

  it('validates saved info and pronunciation arrays', () => {
    expect(validateProfileUpdate({ savedInfo: 'nope' }, baseOptions)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SAVED_INFO' },
    });
    expect(
      validateProfileUpdate(
        {
          savedInfo: [
            { key: 'Role', value: 'A' },
            { key: 'role', value: 'B' },
          ],
        },
        baseOptions,
      ),
    ).toMatchObject({ ok: false, error: { code: 'DUPLICATE_SAVED_INFO_KEY' } });
    expect(
      validateProfileUpdate(
        {
          pronunciation: [
            { term: 'SQL', pronunciation: 'A' },
            { term: 'sql', pronunciation: 'B' },
          ],
        },
        baseOptions,
      ),
    ).toMatchObject({ ok: false, error: { code: 'DUPLICATE_PRONUNCIATION_TERM' } });
  });
});

describe('validateSavedInfoInput / validatePronunciationInput', () => {
  it('rejects oversized lists and invalid entries', () => {
    const tooMany = Array.from({ length: PERSONALIZATION_LIMITS.maxSavedInfo + 1 }, (_, i) => ({
      key: `k${i}`,
      value: 'v',
    }));
    expect(validateSavedInfoInput(tooMany)).toMatchObject({
      ok: false,
      error: { code: 'TOO_MANY_SAVED_INFO' },
    });
    expect(validateSavedInfoInput([{ key: 'k', value: '' }])).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SAVED_INFO_VALUE' },
    });
    expect(validateSavedInfoInput(['bad'])).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SAVED_INFO' },
    });
    expect(
      validatePronunciationInput([{ term: 'x', pronunciation: 'y'.repeat(121) }]),
    ).toMatchObject({
      ok: false,
      error: { code: 'INVALID_PRONUNCIATION_TEXT' },
    });
    expect(validatePronunciationInput(null)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_PRONUNCIATION' },
    });
  });
});

describe('validateStyleInput', () => {
  it('accepts create and partial updates', () => {
    expect(
      validateStyleInput({ name: ' Editor ', description: ' Tightens ', instructions: ' Edit. ' }),
    ).toEqual({
      ok: true,
      value: { name: 'Editor', description: 'Tightens', instructions: 'Edit.' },
    });
    expect(validateStyleInput({ name: 'Editor' }, { partial: true })).toEqual({
      ok: true,
      value: { name: 'Editor' },
    });
  });

  it('rejects missing required fields, unknown keys and oversized values', () => {
    expect(validateStyleInput({ name: 'Editor' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STYLE_INSTRUCTIONS' },
    });
    expect(validateStyleInput({ instructions: 'Edit.' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STYLE_NAME' },
    });
    expect(
      validateStyleInput({ name: 'Editor', instructions: 'Edit.', extra: true }),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNKNOWN_FIELD' },
    });
    expect(validateStyleInput({})).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STYLE_NAME' },
    });
    expect(validateStyleInput({}, { partial: true })).toMatchObject({
      ok: false,
      error: { code: 'EMPTY_STYLE_UPDATE' },
    });
    expect(validateStyleInput({ name: 'x'.repeat(41), instructions: 'Edit.' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STYLE_NAME' },
    });
    expect(
      validateStyleInput({ name: 'Editor', instructions: 'Edit.', description: 'x'.repeat(161) }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_STYLE_DESCRIPTION' } });
    expect(validateStyleInput({ name: 'Editor', instructions: '   ' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_STYLE_INSTRUCTIONS' },
    });
  });

  it('detects case-insensitive duplicate style names', () => {
    expect(findStyleNameConflict([customStyle], 'editor')).toBe(true);
    expect(findStyleNameConflict([customStyle], 'Editor', 'style_1')).toBe(false);
    expect(findStyleNameConflict([customStyle], 'Other')).toBe(false);
  });

  it('ships the six built-in personas', () => {
    expect(PERSONALIZATION_BUILTIN_STYLES.map((style) => style.id)).toEqual([
      'concise',
      'detailed',
      'tutor',
      'friendly',
      'formal',
      'creative',
    ]);
  });
});
