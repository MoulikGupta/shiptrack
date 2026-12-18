/**
 * Turns a 400 VALIDATION_ERROR (or a 409 that names its field, e.g. a duplicate email)
 * into { field: message } so each message can be shown under its own field (IMPLEMENTATION.md §7.5).
 * @returns {Record<string, string>} empty when the error names no field
 */
export function fieldErrorsFromApi(error) {
  if ((error?.status !== 400 && error?.status !== 409) || !Array.isArray(error.details)) {
    return {};
  }
  const errors = {};
  for (const { field, message } of error.details) {
    errors[field] ??= message; // keep the first message per field
  }
  return errors;
}
