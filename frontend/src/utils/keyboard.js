// Helpers for page-wide keyboard shortcuts (IMPLEMENTATION.md E-10).

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * True when the user is typing in a field. Shortcuts must then leave the key alone,
 * so "/" can be typed into a search box and Escape does not throw away a half-filled form.
 */
export function isTypingTarget(element) {
  if (!element) return false;
  return TYPING_TAGS.has(element.tagName) || element.isContentEditable;
}

/** True when a modifier is held: Ctrl+/ or Alt+/ belong to the browser, not to us. */
export function hasModifier(event) {
  return event.ctrlKey || event.metaKey || event.altKey;
}
