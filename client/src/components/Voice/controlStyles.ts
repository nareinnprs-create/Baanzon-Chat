/**
 * Shared look for the voice icon controls that sit in the chat header and the
 * composer action row. The control itself is 44px so the tap target meets the
 * touch floor without an overlapping pseudo-element.
 */
export const VOICE_CONTROL_BUTTON_CLASSES =
  'relative flex min-h-11 min-w-11 items-center justify-center rounded-theme-control-round border border-border-light ' +
  'text-text-secondary transition-colors duration-theme-normal ' +
  'hover:bg-surface-composer-hover hover:text-text-primary ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-xheavy ' +
  'disabled:pointer-events-none disabled:opacity-50 ' +
  'motion-reduce:transition-none';
