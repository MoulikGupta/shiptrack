// Partner API keys (A-15): scope names and form checks (the server checks again).
export const SCOPE_OPTIONS = [
  { value: 'shipments:read', label: 'Read shipments', hint: 'List shipments and read one with its history' },
  { value: 'events:write', label: 'Add tracking events', hint: 'Post events under the same rules as an operator' },
];

const SCOPE_LABELS = Object.fromEntries(SCOPE_OPTIONS.map((scope) => [scope.value, scope.label]));

export const scopeLabel = (scope) => SCOPE_LABELS[scope] ?? scope;

/** How a key is shown after creation: its visible prefix only. */
export const maskedKey = (prefix) => `stk_${prefix}_…`;

/** @returns {Record<string, string>} errors by field */
export function validateApiKey({ name, scopes }) {
  const errors = {};
  if (name.trim().length < 2) errors.name = 'Name must be at least 2 characters';
  else if (name.trim().length > 80) errors.name = 'Name must be at most 80 characters';
  if (scopes.length === 0) errors.scopes = 'Choose at least one permission';
  return errors;
}
