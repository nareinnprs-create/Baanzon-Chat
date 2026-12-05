import { DEFAULT_BRAND_KIT, normalizeBrandKit } from './brandKit';

describe('normalizeBrandKit', () => {
  it('fills an empty input with the shipped identity pack values', () => {
    const result = normalizeBrandKit({});

    expect(result).toEqual({ ok: true, kit: DEFAULT_BRAND_KIT });
  });

  it('keeps a supplied override and fills the rest from the defaults', () => {
    const result = normalizeBrandKit({
      logoUrl: 'https://cdn.example.com/logo.png',
      colors: { accent: '#00c060' },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.kit.logoUrl).toBe('https://cdn.example.com/logo.png');
    expect(result.kit.colors.accent).toBe('#00C060');
    expect(result.kit.colors.primary).toBe(DEFAULT_BRAND_KIT.colors.primary);
    expect(result.kit.font).toBe(DEFAULT_BRAND_KIT.font);
  });

  it('accepts an app-relative logo path', () => {
    const result = normalizeBrandKit({ logoUrl: '/assets/logo.svg' });

    expect(result.ok).toBe(true);
  });

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['protocol-relative', '//evil.example.com/logo.png'],
    ['bare host', 'evil.example.com/logo.png'],
  ])('rejects a %s logo URL, because the value is rendered into output', (_label, logoUrl) => {
    const result = normalizeBrandKit({ logoUrl });

    expect(result.ok).toBe(false);
  });

  it('rejects a colour that is not a six-digit hex value', () => {
    const result = normalizeBrandKit({ colors: { primary: 'graphite' } });

    expect(result).toEqual({
      ok: false,
      message: 'colors.primary must be a #RRGGBB hex colour',
    });
  });

  it('rejects a font outside the renderable set', () => {
    // The PDF renderer can only draw fonts the app ships; a free-text font
    // would silently fall back and make the preview a lie.
    const result = normalizeBrandKit({ font: 'Comic Sans' });

    expect(result.ok).toBe(false);
  });

  it('rejects a non-object body', () => {
    expect(normalizeBrandKit(null).ok).toBe(false);
    expect(normalizeBrandKit('Manrope').ok).toBe(false);
  });
});
