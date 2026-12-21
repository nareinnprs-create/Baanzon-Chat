import {
  PERSONALIZATION_BUILTIN_STYLE_IDS,
  PERSONALIZATION_BUILTIN_STYLES,
  PERSONALIZATION_LIMITS,
  PERSONALIZATION_RESPONSE_STYLE_IDS,
  getBuiltInPersonalizationStyle,
  isPersonalizationBuiltinStyleId,
  isPersonalizationResponseStyleId,
  personalizationConfigSchema,
} from '../src/personalization';

describe('personalization contract', () => {
  it('exposes built-in styles and response style ids', () => {
    expect(PERSONALIZATION_BUILTIN_STYLE_IDS).toHaveLength(6);
    expect(PERSONALIZATION_RESPONSE_STYLE_IDS).toEqual([
      'default',
      ...PERSONALIZATION_BUILTIN_STYLE_IDS,
      'custom',
    ]);
    expect(PERSONALIZATION_BUILTIN_STYLES).toHaveLength(6);
    for (const style of PERSONALIZATION_BUILTIN_STYLES) {
      expect(style.name.length).toBeGreaterThan(0);
      expect(style.description.length).toBeGreaterThan(0);
      expect(style.preview.length).toBeGreaterThan(0);
      expect(style.instructions.length).toBeGreaterThan(0);
    }
  });

  it('parses config defaults and bounds', () => {
    const defaults = personalizationConfigSchema.parse({});
    expect(defaults.enabled).toBe(true);
    expect(defaults.maxCustomInstructionsLength).toBe(PERSONALIZATION_LIMITS.customInstructions);
    expect(defaults.maxCustomStyles).toBe(PERSONALIZATION_LIMITS.maxCustomStyles);

    const custom = personalizationConfigSchema.parse({
      enabled: false,
      maxCustomInstructionsLength: 500,
      maxCustomStyles: 3,
    });
    expect(custom).toEqual({
      enabled: false,
      maxCustomInstructionsLength: 500,
      maxCustomStyles: 3,
    });

    expect(() => personalizationConfigSchema.parse({ maxCustomInstructionsLength: 10 })).toThrow();
    expect(() => personalizationConfigSchema.parse({ maxCustomStyles: 99 })).toThrow();
  });

  it('guards style ids and looks up built-in styles', () => {
    expect(isPersonalizationResponseStyleId('concise')).toBe(true);
    expect(isPersonalizationResponseStyleId('custom')).toBe(true);
    expect(isPersonalizationResponseStyleId('nope')).toBe(false);
    expect(isPersonalizationResponseStyleId(42)).toBe(false);
    expect(isPersonalizationBuiltinStyleId('tutor')).toBe(true);
    expect(isPersonalizationBuiltinStyleId('default')).toBe(false);
    expect(isPersonalizationBuiltinStyleId(null)).toBe(false);
    expect(getBuiltInPersonalizationStyle('formal')?.id).toBe('formal');
    expect(getBuiltInPersonalizationStyle('missing')).toBeUndefined();
  });
});
