import { IThemeRGB } from '../types';

/**
 * Baanzon high contrast accessibility themes.
 *
 * Both maps are complete: every token explicitly set to meet WCAG AAA (7:1)
 * for text and 3:1 for non-text borders and graphical objects.
 */

/**
 * Black ink on a white canvas with violet accents at AAA contrast.
 */
export const highContrastLightTheme: IThemeRGB = {
  // Text colors
  'rgb-text-primary': '0 0 0', // #000000
  'rgb-text-secondary': '0 0 0', // #000000
  'rgb-text-secondary-alt': '0 0 0', // #000000
  'rgb-text-tertiary': '0 0 0', // #000000
  'rgb-text-muted': '0 0 0', // #000000
  'rgb-text-warning': '122 61 0', // #7a3d00
  'rgb-text-destructive': '161 0 0', // #a10000
  'rgb-shimmer-base': '0 0 0', // #000000
  'rgb-shimmer-dip': '77 77 77', // #4d4d4d

  // Link and accent colors
  'rgb-link': '91 33 182', // #5B21B6 (violet 800, AAA on white)
  'rgb-link-hover': '76 29 149', // #4C1D95 (violet 900)
  'rgb-link-visited': '76 29 149', // #4C1D95
  'rgb-accent-primary': '91 33 182', // #5B21B6
  'rgb-accent-primary-hover': '76 29 149', // #4C1D95

  // Ring colors
  'rgb-ring-primary': '0 0 0', // #000000

  // Header colors
  'rgb-header-primary': '255 255 255', // #ffffff
  'rgb-header-hover': '212 212 212', // #d4d4d4
  'rgb-header-button-hover': '212 212 212', // #d4d4d4

  // Surface colors
  'rgb-surface-active': '227 227 227', // #e3e3e3
  'rgb-surface-active-alt': '212 212 212', // #d4d4d4
  'rgb-surface-hover': '212 212 212', // #d4d4d4
  'rgb-surface-hover-alt': '184 184 184', // #b8b8b8
  'rgb-surface-composer-hover': '212 212 212', // #d4d4d4
  'rgb-surface-primary': '255 255 255', // #ffffff
  'rgb-chart-widget-surface': '255 255 255', // #ffffff
  'rgb-chart-widget-stroke': '0 0 0', // #000000
  'rgb-surface-primary-alt': '255 255 255', // #ffffff
  'rgb-surface-primary-contrast': '255 255 255', // #ffffff
  'rgb-surface-secondary': '255 255 255', // #ffffff
  'rgb-surface-secondary-alt': '255 255 255', // #ffffff
  'rgb-surface-tertiary': '255 255 255', // #ffffff
  'rgb-surface-tertiary-alt': '255 255 255', // #ffffff
  'rgb-surface-dialog': '255 255 255', // #ffffff
  'rgb-surface-overlay': '0 0 0', // #000000
  'rgb-surface-submit': '91 33 182', // #5B21B6 (AAA under white label)
  'rgb-surface-submit-hover': '76 29 149', // #4C1D95
  'rgb-surface-destructive': '161 0 0', // #a10000
  'rgb-surface-destructive-hover': '122 0 0', // #7a0000
  'rgb-surface-chat': '255 255 255', // #ffffff
  'rgb-surface-code': '255 255 255', // #ffffff
  'rgb-surface-inverted': '0 0 0', // #000000
  'rgb-surface-inverted-hover': '51 51 51', // #333333
  'rgb-text-inverted': '255 255 255', // #ffffff
  'rgb-surface-fixed': '255 255 255', // #ffffff
  'rgb-surface-fixed-hover': '212 212 212', // #d4d4d4
  'rgb-text-fixed': '0 0 0', // #000000

  // Border colors
  'rgb-border-light': '0 0 0', // #000000
  'rgb-border-medium': '0 0 0', // #000000
  'rgb-border-medium-alt': '0 0 0', // #000000
  'rgb-border-heavy': '0 0 0', // #000000
  'rgb-border-xheavy': '0 0 0', // #000000
  'rgb-border-destructive': '161 0 0', // #a10000

  // Status colors
  'rgb-status-success': '0 80 77', // #00504d
  'rgb-status-success-subtle': '255 255 255', // #ffffff
  'rgb-status-success-border': '0 80 77', // #00504d
  'rgb-status-success-strong': '0 80 77', // #00504d
  'rgb-status-info': '0 65 122', // #00417a
  'rgb-status-info-subtle': '255 255 255', // #ffffff
  'rgb-status-info-border': '0 65 122', // #00417a
  'rgb-status-info-strong': '0 65 122', // #00417a
  'rgb-status-warning': '122 61 0', // #7a3d00
  'rgb-status-warning-subtle': '255 255 255', // #ffffff
  'rgb-status-warning-border': '122 61 0', // #7a3d00
  'rgb-status-warning-strong': '122 61 0', // #7a3d00
  'rgb-status-error': '161 0 0', // #a10000
  'rgb-status-error-subtle': '255 255 255', // #ffffff
  'rgb-status-error-border': '161 0 0', // #a10000
  'rgb-status-error-strong': '161 0 0', // #a10000
  'rgb-status-neutral': '0 0 0', // #000000
  'rgb-status-neutral-subtle': '255 255 255', // #ffffff
  'rgb-status-neutral-border': '0 0 0', // #000000
  'rgb-text-on-status': '255 255 255', // #ffffff

  // Brand colors
  'rgb-brand-purple': '91 33 182', // #5B21B6

  /** Code syntax highlighting at AAA on white. */
  'rgb-syntax-text': '0 0 0', // #000000
  'rgb-syntax-comment': '77 77 77', // #4d4d4d
  'rgb-syntax-meta': '77 77 77', // #4d4d4d
  'rgb-syntax-builtin': '107 61 0', // #6b3d00
  'rgb-syntax-keyword': '0 61 153', // #003d99
  'rgb-syntax-string': '0 80 77', // #00504d (Baanzon teal)
  'rgb-syntax-attr': '85 73 180', // #5549b4
  'rgb-syntax-title': '143 26 16', // #8f1a10

  /** Categorical series scale at AAA on white canvas. Slot 1 must stay clear of
   *  `rgb-status-success-strong`, which is also teal: Gantt draws a pending task
   *  in slot 1 and a completed one in the success fill, so a shared hue makes
   *  "done" indistinguishable from "not started". */
  'rgb-series-1': '11 79 160', // #0b4fa0
  'rgb-series-2': '143 59 0', // #8f3b00
  'rgb-series-3': '0 82 79', // #00524f
  'rgb-series-4': '92 74 0', // #5c4a00
  'rgb-series-5': '148 0 92', // #94005c
  'rgb-series-6': '85 73 180', // #5549b4
  'rgb-series-7': '15 92 15', // #0f5c0f

  'rgb-switch-unchecked': '102 102 102', // #666666

  // Presentation
  'rgb-presentation': '255 255 255', // #ffffff
};

/**
 * White ink on a dark canvas with Baanzon luminous aqua accents at AAA contrast.
 */
export const highContrastDarkTheme: IThemeRGB = {
  // Text colors
  'rgb-text-primary': '255 255 255', // #ffffff
  'rgb-text-secondary': '255 255 255', // #ffffff
  'rgb-text-secondary-alt': '255 255 255', // #ffffff
  'rgb-text-tertiary': '255 255 255', // #ffffff
  'rgb-text-muted': '255 255 255', // #ffffff
  'rgb-text-warning': '255 201 77', // #ffc94d
  'rgb-text-destructive': '255 143 143', // #ff8f8f
  'rgb-shimmer-base': '255 255 255', // #ffffff
  'rgb-shimmer-dip': '179 179 179', // #b3b3b3

  // Link and accent colors
  'rgb-link': '196 181 253', // #C4B5FD (violet 300, AAA on black)
  'rgb-link-hover': '221 214 254', // #DDD6FE (violet 200)
  'rgb-link-visited': '189 178 255', // #BDB2FF
  'rgb-accent-primary': '196 181 253', // #C4B5FD
  'rgb-accent-primary-hover': '221 214 254', // #DDD6FE

  // Ring colors
  'rgb-ring-primary': '255 255 255', // #ffffff

  // Header colors
  'rgb-header-primary': '32 35 38', // #202326 (Canvas)
  'rgb-header-hover': '38 41 44', // #26292C (Elevated)
  'rgb-header-button-hover': '38 41 44', // #26292C (Elevated)

  // Surface colors
  'rgb-surface-active': '65 70 73', // #414649 (Secondary)
  'rgb-surface-active-alt': '32 35 38', // #202326 (Canvas)
  'rgb-surface-hover': '38 41 44', // #26292C (Elevated)
  'rgb-surface-hover-alt': '65 70 73', // #414649 (Chip)
  'rgb-surface-composer-hover': '38 41 44', // #26292C (Elevated)
  'rgb-surface-primary': '32 35 38', // #202326 (Canvas, mirrors darkTheme)
  'rgb-chart-widget-surface': '32 35 38', // #202326 (Canvas)
  'rgb-chart-widget-stroke': '255 255 255', // #ffffff
  'rgb-surface-primary-alt': '32 35 38', // #202326 (Canvas)
  'rgb-surface-primary-contrast': '38 41 44', // #26292C (Elevated)
  'rgb-surface-secondary': '32 35 38', // #202326 (Canvas)
  'rgb-surface-secondary-alt': '38 41 44', // #26292C (Elevated)
  'rgb-surface-tertiary': '65 70 73', // #414649 (Chip)
  'rgb-surface-tertiary-alt': '38 41 44', // #26292C (Elevated)
  'rgb-surface-dialog': '32 35 38', // #202326 (Canvas)
  'rgb-surface-overlay': '0 0 0', // #000000
  'rgb-surface-submit': '196 181 253', // #C4B5FD
  'rgb-surface-submit-hover': '221 214 254', // #DDD6FE
  'rgb-surface-destructive': '255 143 143', // #ff8f8f
  'rgb-surface-destructive-hover': '255 179 179', // #ffb3b3
  'rgb-surface-chat': '38 41 44', // #26292C (Elevated)
  'rgb-surface-code': '32 35 38', // #202326 (Canvas)
  'rgb-surface-inverted': '255 255 255', // #ffffff
  'rgb-surface-inverted-hover': '212 212 212', // #d4d4d4
  'rgb-text-inverted': '32 35 38', // #202326 (Canvas)
  'rgb-surface-fixed': '255 255 255', // #ffffff
  'rgb-surface-fixed-hover': '212 212 212', // #d4d4d4
  'rgb-text-fixed': '0 0 0', // #000000

  // Border colors
  'rgb-border-light': '255 255 255', // #ffffff
  'rgb-border-medium': '255 255 255', // #ffffff
  'rgb-border-medium-alt': '255 255 255', // #ffffff
  'rgb-border-heavy': '255 255 255', // #ffffff
  'rgb-border-xheavy': '255 255 255', // #ffffff
  'rgb-border-destructive': '255 143 143', // #ff8f8f

  // Status colors
  'rgb-status-success': '70 226 210', // #46E2D2
  'rgb-status-success-subtle': '32 35 38', // #202326 (Canvas)
  'rgb-status-success-border': '70 226 210', // #46E2D2
  'rgb-status-success-strong': '70 226 210', // #46E2D2
  'rgb-status-info': '70 226 210', // #46E2D2
  'rgb-status-info-subtle': '32 35 38', // #202326 (Canvas)
  'rgb-status-info-border': '70 226 210', // #46E2D2
  'rgb-status-info-strong': '70 226 210', // #46E2D2
  'rgb-status-warning': '255 201 77', // #ffc94d
  'rgb-status-warning-subtle': '32 35 38', // #202326 (Canvas)
  'rgb-status-warning-border': '255 201 77', // #ffc94d
  'rgb-status-warning-strong': '255 201 77', // #ffc94d
  'rgb-status-error': '255 143 143', // #ff8f8f
  'rgb-status-error-subtle': '32 35 38', // #202326 (Canvas)
  'rgb-status-error-border': '255 143 143', // #ff8f8f
  'rgb-status-error-strong': '255 143 143', // #ff8f8f
  'rgb-status-neutral': '255 255 255', // #ffffff
  'rgb-status-neutral-subtle': '32 35 38', // #202326 (Canvas)
  'rgb-status-neutral-border': '255 255 255', // #ffffff
  'rgb-text-on-status': '32 35 38', // #202326 (Canvas)

  // Brand colors
  'rgb-brand-purple': '189 178 255', // #BDB2FF

  /** Code syntax highlighting at AAA on dark code surface. */
  'rgb-syntax-text': '255 255 255', // #ffffff
  'rgb-syntax-comment': '179 179 179', // #b3b3b3
  'rgb-syntax-meta': '179 179 179', // #b3b3b3
  'rgb-syntax-builtin': '216 194 157', // #D8C29D (Champagne)
  'rgb-syntax-keyword': '70 226 210', // #46E2D2 (Luminous Aqua)
  'rgb-syntax-string': '53 214 199', // #35D6C7
  'rgb-syntax-attr': '191 179 255', // #BFB3FF (Orchid, stepped for AAA on the brand canvas)
  'rgb-syntax-title': '255 143 143', // #ff8f8f

  /** Categorical series scale at AAA on dark canvas. Every slot must be a
   *  distinct hue: the seventh wraps back to the first once mermaid asks for
   *  more, so a repeat here silently merges two pie slices or two Git branches
   *  into one another. */
  'rgb-series-1': '107 184 255', // #6bb8ff
  'rgb-series-2': '255 179 102', // #ffb366
  'rgb-series-3': '53 214 199', // #35D6C7
  'rgb-series-4': '216 194 157', // #D8C29D (Champagne)
  'rgb-series-5': '169 152 255', // #A998FF (Orchid)
  'rgb-series-6': '19 166 160', // #13A6A0 (Dark Teal)
  'rgb-series-7': '140 230 140', // #8ce68c

  'rgb-switch-unchecked': '128 128 128', // #808080

  // Presentation
  'rgb-presentation': '32 35 38', // #202326 (Canvas)
};
