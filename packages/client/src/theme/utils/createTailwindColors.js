/**
 * Single source of truth for the Tailwind semantic color palette.
 *
 * Both Tailwind configs consume this so the `client` SPA and the
 * `@librechat/client` package generate identical color utilities and can
 * never drift apart:
 *   - client/tailwind.config.cjs
 *   - packages/client/tailwind.config.js
 *
 * Semantic tokens resolve to CSS custom properties defined in
 * client/src/style.css (`html`, `.dark`, `.gizmo` blocks). Those variables hold
 * bare `R G B` channel triplets, so `cssVar` wraps them as
 * `rgb(var(--x) / <alpha-value>)`. This makes opacity modifiers work, e.g.
 * `bg-surface-primary/50`. Tokens with an intrinsic alpha use a companion
 * `--x-alpha` variable that is multiplied by Tailwind's opacity modifier. Every
 * token is an `R G B` triplet, so a direct `var(--token)` usage in plain CSS
 * must wrap the channel triplet itself, e.g. `color: rgb(var(--text-primary))`.
 */

const palette = {
  // Baanzon Velvet Nocturne graphite ramp — endpoints are the theme tokens:
  // 900 is the dark canvas (rgb-surface-primary #0B0B0F), 850/800 are the dark
  // active surfaces (#15151B/#24242C), 400/600 are the secondary/muted inks
  // (#A1A1AA/#6E6E79), and 20 is the light canvas ink (#F5F5F7). The retired
  // teal-tinted Deep Ocean ramp lived here before the rebrand.
  gray: {
    20: '#f5f5f7',
    50: '#f7f7f9',
    100: '#ececef',
    200: '#d9d9de',
    300: '#bfbfc7',
    400: '#a1a1aa',
    500: '#85858f',
    600: '#6e6e79',
    650: '#55555f',
    700: '#3f3f49',
    800: '#24242c',
    850: '#15151b',
    900: '#0b0b0f',
  },
  green: {
    50: '#f0faf9',
    100: '#d5f0ee',
    200: '#a8e4e0',
    300: '#6ccfc9',
    400: '#46e2d2',
    500: '#35d6c7',
    550: '#13a6a0',
    600: '#087f83',
    700: '#066b6f',
    800: '#06535a',
    900: '#063c45',
  },
};

const cssVar = (name) => `rgb(var(${name}) / <alpha-value>)`;
const cssVarWithAlpha = (name) => `rgb(var(${name}) / calc(var(${name}-alpha, 1) * <alpha-value>))`;

/**
 * Creates the Tailwind `theme.extend.colors` object backed by CSS variables.
 * This allows dynamic theme switching by changing CSS variable values at
 * runtime (see ThemeProvider / applyTheme).
 */
function createTailwindColors() {
  return {
    ...palette,

    'brand-purple': cssVar('--brand-purple'),
    /* Brand presence colour: the orb, voice states and marketing accents.
       Registered here so bg/border/opacity utilities work, not just the
       hand-written .text-brand-celadon rule in style.css. */
    'brand-celadon': cssVar('--brand-celadon'),
    presentation: cssVar('--presentation'),

    'text-primary': cssVar('--text-primary'),
    'text-secondary': cssVar('--text-secondary'),
    'text-secondary-alt': cssVar('--text-secondary-alt'),
    'text-tertiary': cssVar('--text-tertiary'),
    'text-muted': cssVar('--text-muted'),
    'chart-widget-surface': cssVar('--chart-widget-surface'),
    'chart-widget-stroke': cssVar('--chart-widget-stroke'),
    'text-warning': cssVar('--text-warning'),
    'text-destructive': cssVar('--text-destructive'),

    link: cssVar('--link'),
    'link-hover': cssVar('--link-hover'),
    'link-visited': cssVar('--link-visited'),

    'accent-primary': cssVar('--accent-primary'),
    'accent-primary-hover': cssVar('--accent-primary-hover'),

    'ring-primary': cssVar('--ring-primary'),

    'header-primary': cssVar('--header-primary'),
    'header-hover': cssVar('--header-hover'),
    'header-button-hover': cssVar('--header-button-hover'),

    'surface-active': cssVar('--surface-active'),
    'surface-active-alt': cssVar('--surface-active-alt'),
    'surface-hover': cssVar('--surface-hover'),
    'surface-hover-alt': cssVar('--surface-hover-alt'),
    'surface-composer-hover': cssVar('--surface-composer-hover'),
    'surface-primary': cssVar('--surface-primary'),
    'surface-primary-alt': cssVar('--surface-primary-alt'),
    'surface-primary-contrast': cssVar('--surface-primary-contrast'),
    'surface-secondary': cssVar('--surface-secondary'),
    'surface-secondary-alt': cssVar('--surface-secondary-alt'),
    'surface-tertiary': cssVar('--surface-tertiary'),
    'surface-tertiary-alt': cssVar('--surface-tertiary-alt'),
    'surface-dialog': cssVar('--surface-dialog'),
    'surface-overlay': cssVar('--surface-overlay'),
    'surface-submit': cssVar('--surface-submit'),
    'surface-submit-hover': cssVar('--surface-submit-hover'),
    'surface-destructive': cssVar('--surface-destructive'),
    'surface-destructive-hover': cssVar('--surface-destructive-hover'),
    'surface-chat': cssVar('--surface-chat'),
    'surface-code': cssVar('--surface-code'),
    'surface-qr': cssVar('--surface-qr'),
    'surface-inverted': cssVar('--surface-inverted'),
    'surface-inverted-hover': cssVar('--surface-inverted-hover'),
    'text-inverted': cssVar('--text-inverted'),
    'surface-fixed': cssVar('--surface-fixed'),
    'surface-fixed-hover': cssVar('--surface-fixed-hover'),
    'text-fixed': cssVar('--text-fixed'),

    'border-light': cssVarWithAlpha('--border-light'),
    'border-medium': cssVarWithAlpha('--border-medium'),
    'border-medium-alt': cssVar('--border-medium-alt'),
    'border-heavy': cssVarWithAlpha('--border-heavy'),
    'border-xheavy': cssVarWithAlpha('--border-xheavy'),
    'border-destructive': cssVar('--border-destructive'),

    'status-success': cssVar('--status-success'),
    'status-success-subtle': cssVar('--status-success-subtle'),
    'status-success-border': cssVar('--status-success-border'),
    'status-success-strong': cssVar('--status-success-strong'),
    'status-info': cssVar('--status-info'),
    'status-info-subtle': cssVar('--status-info-subtle'),
    'status-info-border': cssVar('--status-info-border'),
    'status-info-strong': cssVar('--status-info-strong'),
    'status-warning': cssVar('--status-warning'),
    'status-warning-subtle': cssVar('--status-warning-subtle'),
    'status-warning-border': cssVar('--status-warning-border'),
    'status-warning-strong': cssVar('--status-warning-strong'),
    'status-error': cssVar('--status-error'),
    'status-error-subtle': cssVar('--status-error-subtle'),
    'status-error-border': cssVar('--status-error-border'),
    'status-error-strong': cssVar('--status-error-strong'),
    'status-neutral': cssVar('--status-neutral'),
    'status-neutral-subtle': cssVar('--status-neutral-subtle'),
    'status-neutral-border': cssVar('--status-neutral-border'),
    'text-on-status': cssVar('--text-on-status'),

    'series-1': cssVar('--series-1'),
    'series-2': cssVar('--series-2'),
    'series-3': cssVar('--series-3'),
    'series-4': cssVar('--series-4'),
    'series-5': cssVar('--series-5'),
    'series-6': cssVar('--series-6'),
    'series-7': cssVar('--series-7'),

    'switch-unchecked': cssVar('--switch-unchecked'),
  };
}

module.exports = { createTailwindColors };
