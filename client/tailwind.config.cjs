// const { fontFamily } = require('tailwindcss/defaultTheme');
const {
  createTailwindColors,
} = require('../packages/client/src/theme/utils/createTailwindColors.js');
const baanzonTailwindPreset = require('../packages/client/tailwind.preset.cjs');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/**/*.{js,jsx,ts,tsx}',
    // Include component library files
    '../packages/client/src/**/*.{js,jsx,ts,tsx}',
  ],
  // darkMode: 'class',
  darkMode: ['class'],
  presets: [baanzonTailwindPreset],
  theme: {
    fontFamily: {
      sans: ['Manrope', 'Inter', 'system-ui', 'sans-serif'],
      mono: ['JetBrains Mono', 'monospace'],
    },
    // fontFamily: {
    //   sans: ['Söhne', 'sans-serif'],
    //   mono: ['Söhne Mono', 'monospace'],
    // },
    extend: {
      width: {
        authPageWidth: '370px',
      },
      keyframes: {
        'accordion-down': {
          from: { height: 0 },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: 0 },
        },
        /** Radix Collapsible exposes its own height variable, not the accordion one.
         *  The fade rides along so the rows dissolve instead of squashing. Opening
         *  decelerates into place; closing accelerates away, because a decelerating
         *  close stalls over its final pixels before the unmount. */
        'collapsible-down': {
          from: { height: 0, opacity: 0 },
          to: { height: 'var(--radix-collapsible-content-height)', opacity: 1 },
        },
        'collapsible-up': {
          from: { height: 'var(--radix-collapsible-content-height)', opacity: 1 },
          to: { height: 0, opacity: 0 },
        },
        'slide-in-right': {
          '0%': { transform: 'translateX(100%)' },
          '100%': { transform: 'translateX(0)' },
        },
        'slide-in-left': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(0)' },
        },
        'slide-out-left': {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-100%)' },
        },
        'slide-out-right': {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'shortcut-shake': {
          '0%, 100%': { transform: 'translateX(0)' },
          '25%': { transform: 'translateX(-3px)' },
          '75%': { transform: 'translateX(3px)' },
        },
        /** Named distinctly: `blink` is already taken by keyframes in style.css. */
        'logo-blink': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0' },
        },
        'refresh-link-spin': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        'reset-spin': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(-360deg)' },
        },
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-out forwards',
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'collapsible-down': 'collapsible-down 0.3s cubic-bezier(0, 0, 0.2, 1)',
        'collapsible-up': 'collapsible-up 0.2s cubic-bezier(0.4, 0, 1, 1)',
        'slide-in-right': 'slide-in-right 300ms cubic-bezier(0.25, 0.1, 0.25, 1)',
        'slide-in-left': 'slide-in-left 300ms cubic-bezier(0.25, 0.1, 0.25, 1)',
        'slide-out-left': 'slide-out-left 300ms cubic-bezier(0.25, 0.1, 0.25, 1)',
        'slide-out-right': 'slide-out-right 300ms cubic-bezier(0.25, 0.1, 0.25, 1)',
        'shortcut-shake': 'shortcut-shake 0.25s ease-in-out',
        'logo-blink': 'logo-blink 3s infinite',
        'refresh-link-spin': 'refresh-link-spin 650ms cubic-bezier(0.42, 0, 0.58, 1)',
        'reset-spin': 'reset-spin 500ms cubic-bezier(0.22, 1, 0.36, 1)',
      },
      colors: createTailwindColors(),
      /**
       * Design system foundation tokens (docs/UI-SYSTEM.md). Additive only —
       * existing `text-xs/sm/base`, `rounded-sm/md/lg`, `shadow-md` utilities
       * keep their current values. Backed by CSS variables in style.css.
       */
      fontSize: {
        display: [
          'var(--type-display-size)',
          {
            lineHeight: 'var(--type-display-leading)',
            fontWeight: 'var(--type-display-weight)',
            letterSpacing: 'var(--type-display-tracking)',
          },
        ],
        h1: [
          'var(--type-h1-size)',
          {
            lineHeight: 'var(--type-h1-leading)',
            fontWeight: 'var(--type-h1-weight)',
            letterSpacing: 'var(--type-h1-tracking)',
          },
        ],
        h2: [
          'var(--type-h2-size)',
          {
            lineHeight: 'var(--type-h2-leading)',
            fontWeight: 'var(--type-h2-weight)',
            letterSpacing: 'var(--type-h2-tracking)',
          },
        ],
        h3: [
          'var(--type-h3-size)',
          {
            lineHeight: 'var(--type-h3-leading)',
            fontWeight: 'var(--type-h3-weight)',
            letterSpacing: 'var(--type-h3-tracking)',
          },
        ],
        body: [
          'var(--type-body-size)',
          { lineHeight: 'var(--type-body-leading)', fontWeight: 'var(--type-body-weight)' },
        ],
        'body-sm': [
          'var(--type-body-sm-size)',
          {
            lineHeight: 'var(--type-body-sm-leading)',
            fontWeight: 'var(--type-body-sm-weight)',
          },
        ],
        caption: [
          'var(--type-caption-size)',
          {
            lineHeight: 'var(--type-caption-leading)',
            fontWeight: 'var(--type-caption-weight)',
            letterSpacing: 'var(--type-caption-tracking)',
          },
        ],
      },
      spacing: {
        '2xs': 'var(--space-2xs)',
        xs: 'var(--space-xs)',
        sm: 'var(--space-sm)',
        md: 'var(--space-md)',
        lg: 'var(--space-lg)',
        xl: 'var(--space-xl)',
        '2xl': 'var(--space-2xl)',
        '3xl': 'var(--space-3xl)',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        surface: 'var(--radius-surface)',
        'surface-lg': 'var(--radius-surface-lg)',
        pill: 'var(--radius-full)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        popover: 'var(--shadow-popover)',
        dialog: 'var(--shadow-dialog)',
      },
      transitionDuration: {
        fast: 'var(--dur-fast)',
        med: 'var(--dur-med)',
        slow: 'var(--dur-slow)',
      },
      transitionTimingFunction: {
        standard: 'var(--ease-standard)',
        enter: 'var(--ease-enter)',
        exit: 'var(--ease-exit)',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
    require('tailwindcss-radix'),
    // require('@tailwindcss/typography'),
  ],
};
