import {
  LANGUAGES,
  detectLanguage,
  detectScript,
  getLanguages,
  isSupportedLanguage,
  transformLanguage,
  transliterateDevanagariToLatin,
} from './language';

describe('India core language', () => {
  it('exposes 22 Indian languages including Hinglish with scripts and TTS locales', () => {
    const languages = getLanguages();
    expect(languages).toHaveLength(22);
    const codes = languages.map((language) => language.code);
    for (const code of [
      'hi',
      'en',
      'bn',
      'mr',
      'ta',
      'te',
      'gu',
      'kn',
      'ml',
      'pa',
      'or',
      'as',
      'ur',
      'sa',
      'ne',
      'si',
      'ks',
      'mai',
      'sat',
      'bo',
      'ug',
      'hinglish',
    ]) {
      expect(codes).toContain(code);
    }
    for (const language of LANGUAGES) {
      expect(language.name.length).toBeGreaterThan(0);
      expect(language.nativeName.length).toBeGreaterThan(0);
      expect(language.script.length).toBeGreaterThan(0);
      expect(language.tts.length).toBeGreaterThan(0);
    }
    expect(isSupportedLanguage('ta')).toBe(true);
    expect(isSupportedLanguage('xx')).toBe(false);
  });

  it('detects scripts across Indic and Latin text', () => {
    expect(detectScript('नमस्ते दुनिया')).toBe('Devanagari');
    expect(detectScript('বাংলা')).toBe('Bengali');
    expect(detectScript('தமிழ்')).toBe('Tamil');
    expect(detectScript('வணக்கம்')).toBe('Tamil');
    expect(detectScript('Hello there')).toBe('Latin');
    expect(detectScript('')).toBe('Unknown');
  });

  it('detects language and Hinglish from text', () => {
    expect(detectLanguage('नमस्ते, आप कैसे हैं?')).toMatchObject({
      language: 'hi',
      script: 'Devanagari',
      hinglish: false,
    });
    expect(detectLanguage('तुम्ही कसे आहात आणि काय करता')).toMatchObject({ language: 'mr' });
    expect(detectLanguage('வணக்கம் நண்பா').language).toBe('ta');
    expect(detectLanguage('aaj mera kaam kya hai bhai')).toMatchObject({
      language: 'hinglish',
      script: 'Latin',
      hinglish: true,
    });
    expect(detectLanguage('Please send the report today')).toMatchObject({
      language: 'en',
      hinglish: false,
    });
    expect(detectLanguage('   ')).toMatchObject({ language: 'en', confidence: 0, hinglish: false });
  });

  it('transliterates Devanagari to Latin deterministically', () => {
    expect(transliterateDevanagariToLatin('नमस्ते')).toBe('namaste');
    expect(transliterateDevanagariToLatin('भारत')).toBe('bhaarat');
    expect(transformLanguage({ text: 'नमस्ते', targetLanguage: 'hinglish' })).toMatchObject({
      text: 'namaste',
      language: 'hinglish',
      mode: 'hinglish',
      sourceLanguage: 'hi',
    });
  });

  it('translates built-in phrases and words between English, Hindi and Hinglish', () => {
    expect(
      transformLanguage({ text: 'hello', targetLanguage: 'hi', mode: 'standard' }),
    ).toMatchObject({ text: 'नमस्ते', language: 'hi', mode: 'standard', sourceLanguage: 'en' });
    expect(
      transformLanguage({ text: 'good morning', targetLanguage: 'ta', mode: 'standard' }).text,
    ).toBe('காலை வணக்கம்');
    expect(
      transformLanguage({
        text: 'aaj mera kaam kya hai',
        targetLanguage: 'hi',
        mode: 'standard',
      }).text,
    ).toBe('आज मेरा काम क्या है');
    expect(transformLanguage({ text: 'hello', targetLanguage: 'en', mode: 'hinglish' }).text).toBe(
      'Namaste',
    );
    expect(transformLanguage({ text: 'नमस्ते', targetLanguage: 'en', mode: 'standard' }).text).toBe(
      'hello',
    );
  });

  it('rejects empty text and unsupported languages or modes', () => {
    expect(() => transformLanguage({ text: '  ', targetLanguage: 'hi' })).toThrow(
      /text is required/,
    );
    expect(() => transformLanguage({ text: 'hi', targetLanguage: 'zz' })).toThrow(/Unsupported/);
    expect(() =>
      transformLanguage({ text: 'hi', targetLanguage: 'hi', mode: 'bogus' as never }),
    ).toThrow(/mode must be/);
  });
});
