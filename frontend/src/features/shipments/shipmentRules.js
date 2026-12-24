// Shipment field rules from IMPLEMENTATION.md F-04 §4 (also used for edits, F-06).
// The server checks them again; these give quick feedback in the form.
export const CONSIGNEE_MIN = 2;
export const CONSIGNEE_MAX = 120;
const MAX_WEIGHT_KG = 100000;
const WEIGHT_PATTERN = /^\d+(\.\d{1,2})?$/; // positive number, at most 2 decimals

export const SHIPMENT_FIELDS = ['origin', 'destination', 'consignee', 'weightKg', 'expectedDeliveryDate'];
// Field names as the form shows them, for messages that list fields.
export const FIELD_LABELS = {
  origin: 'Origin',
  destination: 'Destination',
  consignee: 'Consignee',
  weightKg: 'Weight',
  expectedDeliveryDate: 'Expected delivery',
};

// Today as YYYY-MM-DD in the browser's timezone ('en-CA' formats dates that way).
export const todayString = () => new Date().toLocaleDateString('en-CA');

/**
 * @param {object} values form values (weightKg as typed text)
 * @param {{ checkDateInPast?: boolean }} [options] edits keep an old date unless it is changed
 * @returns {Record<string, string>} one message per invalid field
 */
export function validateShipment(values, { checkDateInPast = true } = {}) {
  const errors = {};
  if (!values.origin) errors.origin = 'Choose an origin.';
  if (!values.destination) errors.destination = 'Choose a destination.';
  else if (values.destination === values.origin) errors.destination = 'Destination must differ from origin.';

  const consignee = values.consignee.trim();
  if (!consignee) errors.consignee = 'Enter the consignee.';
  else if (consignee.length < CONSIGNEE_MIN || consignee.length > CONSIGNEE_MAX) {
    errors.consignee = `Consignee must be ${CONSIGNEE_MIN}–${CONSIGNEE_MAX} characters.`;
  }

  const weight = String(values.weightKg).trim();
  if (!weight) errors.weightKg = 'Enter the weight.';
  else if (!WEIGHT_PATTERN.test(weight) || Number(weight) <= 0)
    errors.weightKg = 'Weight must be a positive number with at most 2 decimals.';
  else if (Number(weight) > MAX_WEIGHT_KG) errors.weightKg = `Weight must be at most ${MAX_WEIGHT_KG} kg.`;

  if (checkDateInPast && values.expectedDeliveryDate && values.expectedDeliveryDate < todayString()) {
    errors.expectedDeliveryDate = 'Expected delivery date cannot be in the past.';
  }
  return errors;
}

/** Moves focus to the first field with an error (IMPLEMENTATION.md §7.5). */
export function focusFirstInvalid(errors, idFor) {
  const first = SHIPMENT_FIELDS.find((field) => errors[field]);
  if (first) document.getElementById(idFor(first))?.focus();
}
