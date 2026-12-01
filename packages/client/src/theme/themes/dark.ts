import { IThemeRGB } from '../types';

/**
 * Baanzon Graphite — Dark Theme
 * Graphite canvas, celadon voice, violet action.
 *
 * Palette source: BAANZON CHAT Production Identity Pack v2. Celadon (#B7D6C3)
 * carries secondary text and links here rather than a neutral grey: it is the
 * pack's presence colour and it measures 9.9:1 on the #202326 canvas.
 * `contrast.spec.ts` holds the text, border and fill pairs.
 */
export const darkTheme: IThemeRGB = {
  // Text colors
  'rgb-text-primary': '240 240 233', // #F0F0E9 (Soft White)
  'rgb-text-secondary': '183 214 195', // #B7D6C3 (Celadon, 9.9:1)
  'rgb-text-secondary-alt': '169 182 173', // #A9B6AD (Celadon muted, AA on fills)
  'rgb-text-tertiary': '169 182 173', // #A9B6AD
  'rgb-text-muted': '169 182 173', // #A9B6AD
  'rgb-text-warning': '252 211 77', // #fcd34d (amber-300)
  'rgb-text-destructive': '255 92 108', // #FF5C6C (Velvet Red)
  'rgb-shimmer-base': '240 240 233', // #F0F0E9, carried at 0.8 alpha
  'rgb-shimmer-dip': '122 132 126', // #7A847E

  // Link and accent colors
  'rgb-link': '183 214 195', // #B7D6C3 (Celadon)
  'rgb-link-hover': '212 230 219', // #D4E6DB (Celadon light)
  'rgb-link-visited': '167 139 250', // #A78BFA (Violet 400)
  'rgb-accent-primary': '139 92 246', // #8B5CF6 (Brand accent)
  'rgb-accent-primary-hover': '167 139 250', // #A78BFA

  // Ring colors
  'rgb-ring-primary': '139 92 246', // #8B5CF6 (Brand accent)

  // Header colors
  'rgb-header-primary': '32 35 38', // #202326 (Canvas)
  'rgb-header-hover': '38 41 44', // #26292C (Elevated)
  'rgb-header-button-hover': '32 35 38', // #202326 (Canvas)

  // Surface colors
  'rgb-surface-active': '65 70 73', // #414649 (Secondary)
  'rgb-surface-active-alt': '32 35 38', // #202326 (Canvas)
  'rgb-surface-hover': '38 41 44', // #26292C (Elevated)
  'rgb-surface-hover-alt': '65 70 73', // #414649 (Chip)
  'rgb-surface-composer-hover': '38 41 44', // #26292C (Elevated)
  'rgb-surface-primary': '32 35 38', // #202326 (Canvas)
  'rgb-chart-widget-surface': '38 41 44', // #26292C (Elevated)
  'rgb-chart-widget-stroke': '65 70 73', // #414649 (Chip)
  'rgb-surface-primary-alt': '32 35 38', // #202326 (Canvas)
  'rgb-surface-primary-contrast': '38 41 44', // #26292C (Elevated)
  'rgb-surface-secondary': '32 35 38', // #202326 (Canvas)
  'rgb-surface-secondary-alt': '38 41 44', // #26292C (Elevated)
  'rgb-surface-tertiary': '65 70 73', // #414649 (Chip)
  'rgb-surface-tertiary-alt': '38 41 44', // #26292C (Elevated)
  'rgb-surface-dialog': '38 41 44', // #26292C (Elevated)
  'rgb-surface-overlay': '0 0 0', // #000 (black)
  'rgb-surface-submit': '167 139 250', // #A78BFA (dark label at 5.7:1)
  'rgb-surface-submit-hover': '139 92 246', // #8B5CF6
  'rgb-surface-destructive': '143 18 32', // #8f1220
  'rgb-surface-destructive-hover': '118 14 28', // #760e1c
  'rgb-surface-chat': '38 41 44', // #26292C (Elevated)
  'rgb-surface-code': '32 35 38', // #202326 (Canvas)
  'rgb-surface-inverted': '240 240 233', // #F0F0E9 (Soft White)
  'rgb-surface-inverted-hover': '183 214 195', // #B7D6C3 (Celadon)
  'rgb-text-inverted': '32 35 38', // #202326 (Canvas)
  'rgb-surface-fixed': '240 240 233', // #F0F0E9
  'rgb-surface-fixed-hover': '183 214 195', // #B7D6C3
  'rgb-text-fixed': '32 35 38', // #202326

  // Border colors
  'rgb-border-light': '65 70 73', // #414649 (Secondary)
  'rgb-border-medium': '80 86 88', // #505658 (Tertiary)
  'rgb-border-medium-alt': '80 86 88', // #505658
  'rgb-border-heavy': '96 103 105', // #606769
  'rgb-border-xheavy': '122 132 126', // #7A847E
  'rgb-border-destructive': '243 68 86', // #F34456

  // Status colors
  'rgb-status-success': '74 222 128', // #4ADE80
  'rgb-status-success-subtle': '13 42 26', // #0D2A1A
  'rgb-status-success-border': '22 101 52', // #166534
  'rgb-status-success-strong': '74 222 128', // #4ADE80
  'rgb-status-info': '120 217 255', // #78D9FF
  'rgb-status-info-subtle': '11 42 61', // #0B2A3D
  'rgb-status-info-border': '46 122 160', // #2E7AA0
  'rgb-status-info-strong': '120 217 255', // #78D9FF
  'rgb-status-warning': '252 211 77', // #fcd34d (amber-300)
  'rgb-status-warning-subtle': '42 33 6', // #2A2106
  'rgb-status-warning-border': '146 64 14', // #92400e (amber-800)
  'rgb-status-warning-strong': '146 64 14', // #92400e
  'rgb-status-error': '255 154 165', // #FF9AA5
  'rgb-status-error-subtle': '56 16 23', // #381017
  'rgb-status-error-border': '143 18 32', // #8f1220
  'rgb-status-error-strong': '143 18 32', // #8f1220
  'rgb-status-neutral': '183 214 195', // #B7D6C3 (Celadon)
  'rgb-status-neutral-subtle': '48 52 56', // #303438 (Surface)
  'rgb-status-neutral-border': '65 70 73', // #414649
  'rgb-text-on-status': '11 11 15', // #0B0B0F (dark text on light status)

  // Brand colors
  'rgb-brand-purple': '183 165 255', // #B7A5FF (Soft Orchid)

  /** Code syntax highlighting, measured against the `surface-code` fill. */
  'rgb-syntax-text': '240 240 233', // #F0F0E9
  'rgb-syntax-comment': '169 182 173', // #A9B6AD
  'rgb-syntax-meta': '183 214 195', // #B7D6C3
  'rgb-syntax-builtin': '216 194 157', // #D8C29D (Champagne)
  'rgb-syntax-keyword': '167 139 250', // #A78BFA (Violet 400)
  'rgb-syntax-string': '155 208 255', // #9BD0FF (Sky)
  'rgb-syntax-attr': '196 176 255', // #C4B0FF (Violet 300)
  'rgb-syntax-title': '255 154 165', // #FF9AA5

  /** Categorical series scale - slot order is the CVD-safety mechanism. */
  'rgb-series-1': '56 189 248', // #38BDF8 (Sky)
  'rgb-series-2': '255 159 107', // #FF9F6B (Peach)
  'rgb-series-3': '53 214 199', // #35D6C7 (Aqua)
  'rgb-series-4': '216 194 157', // #D8C29D (Champagne)
  'rgb-series-5': '167 139 250', // #A78BFA (Violet 400)
  'rgb-series-6': '20 184 166', // #14B8A6 (Teal)
  'rgb-series-7': '163 230 53', // #A3E635 (Lime)

  /** Unchecked switch track. 4.1:1 against canvas (#202326). */
  'rgb-switch-unchecked': '122 132 126', // #7A847E

  // Presentation
  'rgb-presentation': '38 41 44', // #26292C (Elevated)
};
