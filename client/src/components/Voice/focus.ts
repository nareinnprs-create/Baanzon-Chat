const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps Tab / Shift+Tab inside an open voice dialog. The caller owns Escape
 * and focus restoration so each surface can return focus to its own trigger.
 */
export function trapTabKey(event: KeyboardEvent, container: HTMLElement | null): void {
  if (event.key !== 'Tab' || !container) {
    return;
  }
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (nodes.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || active === container || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
    return;
  }
  if (active === last) {
    event.preventDefault();
    first.focus();
  }
}

interface SavedState {
  element: Element;
  inert: boolean;
  ariaHidden: string | null;
}

/**
 * Marks every sibling of a body-level overlay `inert` + `aria-hidden` so the
 * page behind a modal voice session is unreachable by keyboard and AT.
 * Returns a restore function for cleanup.
 */
export function inertBackground(overlay: Element | null): () => void {
  if (typeof document === 'undefined' || overlay == null) {
    return () => undefined;
  }
  const saved: SavedState[] = [];
  for (const child of Array.from(document.body.children)) {
    if (child === overlay || child.contains(overlay)) {
      continue;
    }
    saved.push({
      element: child,
      inert: child.hasAttribute('inert'),
      ariaHidden: child.getAttribute('aria-hidden'),
    });
    child.setAttribute('inert', '');
    child.setAttribute('aria-hidden', 'true');
  }
  return () => {
    for (const entry of saved) {
      if (!entry.inert) {
        entry.element.removeAttribute('inert');
      }
      if (entry.ariaHidden == null) {
        entry.element.removeAttribute('aria-hidden');
      } else {
        entry.element.setAttribute('aria-hidden', entry.ariaHidden);
      }
    }
  };
}
