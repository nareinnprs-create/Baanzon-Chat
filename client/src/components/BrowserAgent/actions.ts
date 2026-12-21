import type { BrowserAction, BrowserActionType, BrowserFormField } from './types';

/**
 * Builds a validated backend action from the compact action-builder fields.
 * Returns `null` when the inputs cannot form a valid action, so the UI can
 * show a localized validation message instead of sending a bad plan.
 */
export function buildActionFromFields(
  type: BrowserActionType,
  target: string,
  value: string,
): BrowserAction | null {
  const trimmedTarget = target.trim();
  const trimmedValue = value.trim();
  switch (type) {
    case 'navigate': {
      const url = trimmedValue || trimmedTarget;
      return url ? { type, url } : null;
    }
    case 'click':
      return trimmedTarget ? { type, selector: trimmedTarget } : null;
    case 'type':
      return trimmedTarget ? { type, selector: trimmedTarget, text: value } : null;
    case 'select':
      return trimmedTarget && trimmedValue
        ? { type, selector: trimmedTarget, option: trimmedValue }
        : null;
    case 'scroll': {
      const amount = Number(trimmedValue);
      return Number.isFinite(amount) && amount > 0
        ? { type, amount: Math.floor(amount) }
        : { type };
    }
    case 'wait': {
      if (trimmedTarget) {
        return { type, selector: trimmedTarget };
      }
      const ms = Number(trimmedValue);
      return Number.isFinite(ms) && ms >= 0 ? { type, ms: Math.floor(ms) } : null;
    }
    case 'extractText':
    case 'extractLinks':
    case 'extractTables':
      return trimmedTarget ? { type, selector: trimmedTarget } : { type };
    case 'screenshot':
      return trimmedValue === 'true' || trimmedValue === 'full'
        ? { type, fullPage: true }
        : { type };
    case 'goBack':
    case 'goForward':
    case 'listTabs':
      return { type };
    case 'openTab':
      return trimmedTarget ? { type, url: trimmedTarget } : { type };
    case 'switchTab':
    case 'closeTab':
      return trimmedTarget ? { type, tabId: trimmedTarget } : null;
    case 'fillForm': {
      if (!trimmedTarget) {
        return null;
      }
      try {
        const parsed = JSON.parse(trimmedTarget) as unknown;
        if (!Array.isArray(parsed) || parsed.length === 0) {
          return null;
        }
        const fields: BrowserFormField[] = [];
        for (const entry of parsed) {
          if (
            entry == null ||
            typeof entry !== 'object' ||
            typeof (entry as BrowserFormField).selector !== 'string' ||
            typeof (entry as BrowserFormField).value !== 'string' ||
            (entry as BrowserFormField).selector.trim() === ''
          ) {
            return null;
          }
          fields.push({
            selector: (entry as BrowserFormField).selector.trim(),
            value: (entry as BrowserFormField).value,
          });
        }
        const submitSelector = trimmedValue || undefined;
        return submitSelector ? { type, fields, submitSelector } : { type, fields };
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}
