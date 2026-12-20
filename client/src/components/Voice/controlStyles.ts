/**
 * Shared look for the voice icon controls that sit in the chat header and the
 * composer action row. The `after` pseudo-element grows the hit target from the
 * theme control height to at least 44px without changing the visual size.
 */
export const VOICE_CONTROL_BUTTON_CLASSES =
  'relative flex size-theme-control items-center justify-center rounded-theme-control-round border border-border-light ' +
  'text-text-secondary transition-colors duration-theme-normal ' +
  'hover:bg-surface-composer-hover hover:text-text-primary ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-xheavy ' +
  'disabled:pointer-events-none disabled:opacity-50 ' +
  "after:absolute after:-inset-1 after:content-[''] " +
  'motion-reduce:transition-none';
