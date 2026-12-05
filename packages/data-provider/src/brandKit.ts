/**
 * The brand kit a generated image or a white-label PDF is painted with.
 *
 * One shape, shared by the client picker, the Images templates and the PDF
 * renderer, so a kit edited in Settings renders identically in both outputs.
 * The defaults are the approved Production Identity Pack v2 values
 * (`modules-upgrade-plan.md` §1.5); a stored record is always a complete kit,
 * never a patch, so there is no merge order to get wrong.
 */

export const BRAND_KIT_FONTS = ['Manrope', 'Inter', 'Georgia'] as const;

export type BrandKitFont = (typeof BRAND_KIT_FONTS)[number];

export interface BrandKitColors {
  /** Headings and the mark. Graphite in the shipped kit. */
  primary: string;
  /** The single accent. Celadon in the shipped kit. */
  accent: string;
  /** Page background behind generated output. Soft White in the shipped kit. */
  surface: string;
}

export interface BrandKit {
  /** Absolute `https:` URL or an app-relative path. `null` = the shipped lockup. */
  logoUrl: string | null;
  font: BrandKitFont;
  colors: BrandKitColors;
}

export const DEFAULT_BRAND_KIT: BrandKit = {
  logoUrl: null,
  font: 'Manrope',
  colors: {
    primary: '#303438',
    accent: '#B7D6C3',
    surface: '#F0F0E9',
  },
};

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

function isSafeLogoUrl(value: string): boolean {
  // Only what a <img> can load without executing: https, or an app-relative path.
  return value.startsWith('https://') || (value.startsWith('/') && !value.startsWith('//'));
}

function readColor(
  value: unknown,
  fallback: string,
  field: keyof BrandKitColors,
): { value: string } | { error: string } {
  if (value === undefined) {
    return { value: fallback };
  }
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) {
    return { error: `colors.${field} must be a #RRGGBB hex colour` };
  }
  return { value: value.toUpperCase() };
}

export type BrandKitValidation =
  | { ok: true; kit: BrandKit }
  | { ok: false; message: string };

/**
 * Validates a partial kit and fills the rest from {@link DEFAULT_BRAND_KIT}.
 * Called at the trust boundary (the route handler) rather than trusted from the
 * client, because these values are interpolated into generated output.
 */
export function normalizeBrandKit(input: unknown): BrandKitValidation {
  if (input == null || typeof input !== 'object') {
    return { ok: false, message: 'brand kit must be an object' };
  }
  const raw = input as { logoUrl?: unknown; font?: unknown; colors?: unknown };

  let logoUrl = DEFAULT_BRAND_KIT.logoUrl;
  if (raw.logoUrl !== undefined) {
    if (raw.logoUrl !== null && typeof raw.logoUrl !== 'string') {
      return { ok: false, message: 'logoUrl must be a string or null' };
    }
    if (typeof raw.logoUrl === 'string' && !isSafeLogoUrl(raw.logoUrl)) {
      return { ok: false, message: 'logoUrl must be an https URL or an app-relative path' };
    }
    logoUrl = raw.logoUrl as string | null;
  }

  let font = DEFAULT_BRAND_KIT.font;
  if (raw.font !== undefined) {
    if (!BRAND_KIT_FONTS.includes(raw.font as BrandKitFont)) {
      return { ok: false, message: `font must be one of: ${BRAND_KIT_FONTS.join(', ')}` };
    }
    font = raw.font as BrandKitFont;
  }

  if (raw.colors !== undefined && (raw.colors === null || typeof raw.colors !== 'object')) {
    return { ok: false, message: 'colors must be an object' };
  }
  const rawColors = (raw.colors ?? {}) as Record<string, unknown>;
  const primary = readColor(rawColors.primary, DEFAULT_BRAND_KIT.colors.primary, 'primary');
  if ('error' in primary) {
    return { ok: false, message: primary.error };
  }
  const accent = readColor(rawColors.accent, DEFAULT_BRAND_KIT.colors.accent, 'accent');
  if ('error' in accent) {
    return { ok: false, message: accent.error };
  }
  const surface = readColor(rawColors.surface, DEFAULT_BRAND_KIT.colors.surface, 'surface');
  if ('error' in surface) {
    return { ok: false, message: surface.error };
  }

  return {
    ok: true,
    kit: {
      logoUrl,
      font,
      colors: { primary: primary.value, accent: accent.value, surface: surface.value },
    },
  };
}
