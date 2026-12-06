import type { IThemeRGB } from '../types';
import { defaultTheme } from './default';
import { darkTheme } from './dark';

/**
 * WCAG AA for body copy. The themes are hand-maintained RGB triplets, so a
 * palette edit can quietly drop a pair under the floor. This holds the pairs
 * the UI actually renders; `highContrast.spec.ts` holds the AAA modes.
 */
const WCAG_AA_TEXT = 4.5;
/** WCAG 1.4.11, for boundaries that carry state (focus rings, control edges). */
const WCAG_NON_TEXT = 3;

type Rgb = [number, number, number];

function relativeLuminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Surfaces body copy renders on. `surface-tertiary` is deliberately absent:
 *  it is a chip and badge fill, and muted text is not laid on it. */
const textSurfaces: Array<keyof IThemeRGB> = [
  'rgb-surface-primary',
  'rgb-surface-primary-alt',
  'rgb-surface-secondary',
  'rgb-surface-secondary-alt',
  'rgb-surface-chat',
  'rgb-surface-dialog',
  'rgb-surface-code',
  'rgb-surface-hover',
  'rgb-header-primary',
];

const textTokens: Array<keyof IThemeRGB> = [
  'rgb-text-primary',
  'rgb-text-secondary',
  'rgb-text-secondary-alt',
  'rgb-text-tertiary',
  'rgb-text-muted',
];

/** Boundaries that tell a user where a control starts or that it has focus. */
const interactiveBoundaries: Array<keyof IThemeRGB> = [
  'rgb-ring-primary',
  'rgb-border-xheavy',
  'rgb-switch-unchecked',
];

/** Token lookup that fails loudly: a missing token is a broken theme, and
 *  passing `undefined` into the ratio maths would report a nonsense number. */
function toRgb(theme: IThemeRGB, token: keyof IThemeRGB): Rgb {
  const value = theme[token];
  if (typeof value !== 'string') {
    throw new Error(`theme is missing ${token}`);
  }
  const [r, g, b] = value.split(/\s+/).map(Number);
  return [r, g, b];
}

describe.each([
  ['light', defaultTheme],
  ['dark', darkTheme],
])('%s theme contrast', (_mode, theme) => {
  it('renders every text token at AA on every text surface', () => {
    const failures: string[] = [];

    for (const text of textTokens) {
      for (const surface of textSurfaces) {
        const ratio = contrastRatio(toRgb(theme, text), toRgb(theme, surface));
        if (ratio < WCAG_AA_TEXT) {
          failures.push(`${text} on ${surface}: ${ratio.toFixed(2)}:1`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it('renders the link at AA on the primary surface', () => {
    expect(
      contrastRatio(toRgb(theme, 'rgb-link'), toRgb(theme, 'rgb-surface-primary')),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it('carries a readable label on the submit fill', () => {
    expect(
      contrastRatio(toRgb(theme, 'rgb-text-on-status'), toRgb(theme, 'rgb-surface-submit')),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  /** Components paint the submit fill with `text-text-inverted`, not
   *  `text-on-status`. Both labels have to clear AA, or a button reads fine in
   *  one theme and fails axe in the other. */
  it('carries the inverted label on the submit fill', () => {
    expect(
      contrastRatio(toRgb(theme, 'rgb-text-inverted'), toRgb(theme, 'rgb-surface-submit')),
    ).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it('marks interactive boundaries at 3:1 against the primary surface', () => {
    for (const token of interactiveBoundaries) {
      expect(
        contrastRatio(toRgb(theme, token), toRgb(theme, 'rgb-surface-primary')),
      ).toBeGreaterThanOrEqual(WCAG_NON_TEXT);
    }
  });
});
