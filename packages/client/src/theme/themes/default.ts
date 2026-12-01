import { IThemeRGB } from '../types';

/**
 * Baanzon Celadon Paper — Light Theme
 * Soft-white paper, graphite type, celadon surfaces, violet action.
 *
 * Palette source: BAANZON CHAT Production Identity Pack v2. Two values are
 * stepped away from the pack because the pack's own numbers miss WCAG AA at
 * the sizes they are used: `text-secondary` is #5E6466 rather than #707778
 * (4.08:1 on the #F0F0E9 canvas, under the 4.5 body minimum) and
 * `surface-submit` is #7C3AED rather than the #8B5CF6 accent (4.18:1 with
 * white label text). `contrast.spec.ts` holds both.
 */
export const defaultTheme: IThemeRGB = {
  // Text colors
  'rgb-text-primary': '48 52 56', // #303438 (Graphite)
  'rgb-text-secondary': '94 100 102', // #5E6466 (Steel, stepped for AA on canvas)
  'rgb-text-secondary-alt': '94 100 102', // #5E6466 (Steel, AA on the tertiary chip fill)
  'rgb-text-tertiary': '94 100 102', // #5E6466 (Steel)
  'rgb-text-muted': '102 108 110', // #666C6E (Steel, stepped for AA on canvas)
  'rgb-text-warning': '168 84 8', // #A85408 (amber, stepped for the #F0F0E9 canvas)
  'rgb-text-destructive': '184 28 45', // #B81C2D (stepped for the #F0F0E9 canvas)
  'rgb-shimmer-base': '48 52 56', // #303438, matching text-primary
  'rgb-shimmer-dip': '112 119 120', // #707778

  // Link and accent colors
  'rgb-link': '109 40 217', // #6D28D9 (Violet 700, AA on paper)
  'rgb-link-hover': '91 33 182', // #5B21B6 (Violet 800)
  'rgb-link-visited': '124 58 237', // #7C3AED (Violet 600)
  'rgb-accent-primary': '139 92 246', // #8B5CF6 (Brand accent)
  'rgb-accent-primary-hover': '124 58 237', // #7C3AED

  // Ring colors
  'rgb-ring-primary': '139 92 246', // #8B5CF6 (Brand accent)

  // Header colors
  'rgb-header-primary': '255 255 255', // #FFFFFF (Surface)
  'rgb-header-hover': '240 240 233', // #F0F0E9 (Canvas)
  'rgb-header-button-hover': '240 240 233', // #F0F0E9 (Canvas)

  // Surface colors
  'rgb-surface-active': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-active-alt': '212 230 219', // #D4E6DB (Tertiary)
  'rgb-surface-hover': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-hover-alt': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-composer-hover': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-primary': '255 255 255', // #FFFFFF (Surface)
  'rgb-chart-widget-surface': '255 255 255', // #FFFFFF
  'rgb-chart-widget-stroke': '212 230 219', // #D4E6DB (Tertiary)
  'rgb-surface-primary-alt': '240 240 233', // #F0F0E9 (Canvas)
  'rgb-surface-primary-contrast': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-secondary': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-secondary-alt': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-tertiary': '236 244 239', // #ECF4EF (Secondary; series marks need the lighter fill)
  'rgb-surface-tertiary-alt': '255 255 255', // #FFFFFF (Surface)
  'rgb-surface-dialog': '255 255 255', // #FFFFFF (Surface)
  'rgb-surface-overlay': '48 52 56', // #303438 (Graphite overlay)
  'rgb-surface-submit': '124 58 237', // #7C3AED (Violet 600, AA with white label)
  'rgb-surface-submit-hover': '109 40 217', // #6D28D9 (Violet 700)
  'rgb-surface-destructive': '178 24 40', // #b21828
  'rgb-surface-destructive-hover': '143 18 32', // #8f1220
  'rgb-surface-chat': '255 255 255', // #FFFFFF (Surface)
  'rgb-surface-code': '236 244 239', // #ECF4EF (Secondary)
  'rgb-surface-inverted': '48 52 56', // #303438 (Graphite)
  'rgb-surface-inverted-hover': '94 100 102', // #5E6466 (Steel)
  'rgb-text-inverted': '255 255 255', // #FFFFFF
  'rgb-surface-fixed': '255 255 255', // #FFFFFF
  'rgb-surface-fixed-hover': '236 244 239', // #ECF4EF
  'rgb-text-fixed': '48 52 56', // #303438

  // Border colors
  'rgb-border-light': '216 220 216', // #D8DCD8 (Graphite at low alpha over paper)
  'rgb-border-medium': '200 206 202', // #C8CECA
  'rgb-border-medium-alt': '200 206 202', // #C8CECA
  'rgb-border-heavy': '168 176 171', // #A8B0AB
  'rgb-border-xheavy': '112 119 120', // #707778 (Steel)
  'rgb-border-destructive': '217 40 56', // #d92838

  // Status colors
  'rgb-status-success': '4 120 87', // #047857 (green-700)
  'rgb-status-success-subtle': '232 246 239', // #ECF6EF (green-tinted paper)
  'rgb-status-success-border': '110 231 183', // #6ee7b7 (green-300)
  'rgb-status-success-strong': '2 133 94', // #02855e
  'rgb-status-info': '7 121 125', // #07797D (Baanzon Teal, stepped for the Mist fill)
  'rgb-status-info-subtle': '228 242 242', // #E4F2F2
  'rgb-status-info-border': '106 198 204', // #6AC6CC
  'rgb-status-info-strong': '7 121 125', // #07797D
  'rgb-status-warning': '180 83 9', // #b45309 (amber-700)
  'rgb-status-warning-subtle': '255 251 235', // #fffbeb (amber-50)
  'rgb-status-warning-border': '252 211 77', // #fcd34d (amber-300)
  'rgb-status-warning-strong': '180 83 9', // #b45309
  'rgb-status-error': '178 24 40', // #b21828
  'rgb-status-error-subtle': '254 242 244', // #fef2f4
  'rgb-status-error-border': '255 154 165', // #FF9AA5
  'rgb-status-error-strong': '217 40 56', // #d92838
  'rgb-status-neutral': '94 100 102', // #5E6466 (Steel, matching text-secondary)
  'rgb-status-neutral-subtle': '236 244 239', // #ECF4EF (Secondary)
  'rgb-status-neutral-border': '200 206 202', // #C8CECA
  'rgb-text-on-status': '255 255 255', // #FFFFFF

  // Brand colors
  'rgb-brand-purple': '155 138 251', // #9B8AFB (Soft Orchid, contrasting foreground)

  /** Code syntax highlighting, measured against the `surface-code` fill. */
  'rgb-syntax-text': '48 52 56', // #303438
  'rgb-syntax-comment': '112 119 120', // #707778
  'rgb-syntax-meta': '94 100 102', // #5E6466
  'rgb-syntax-builtin': '154 103 0', // #9a6700
  'rgb-syntax-keyword': '109 40 217', // #6D28D9 (Violet 700)
  'rgb-syntax-string': '14 122 100', // #0E7A64 (Deep Teal)
  'rgb-syntax-attr': '139 92 246', // #8B5CF6 (Brand accent)
  'rgb-syntax-title': '190 18 60', // #BE123C (Rose)

  /** Categorical series scale. CVD-safe, slot order is the mechanism. */
  'rgb-series-1': '28 111 232', // #1C6FE8 (Sky)
  'rgb-series-2': '232 89 12', // #E8590C (Orange)
  'rgb-series-3': '14 148 136', // #0E9488 (Teal-green, WCAG-compliant)
  'rgb-series-4': '184 116 2', // #B87402 (Amber, WCAG-compliant)
  'rgb-series-5': '139 92 246', // #8B5CF6 (Brand accent, WCAG-compliant)
  'rgb-series-6': '140 106 47', // #8C6A2F (Umber, WCAG-compliant)
  'rgb-series-7': '162 28 175', // #A21CAF (Fuchsia)

  /** Unchecked switch track. 3.74:1 against white surface (#FFFFFF). */
  'rgb-switch-unchecked': '131 131 143', // #83838F (3:1 on white and on graphite)

  // Presentation
  'rgb-presentation': '255 255 255', // #FFFFFF
};
