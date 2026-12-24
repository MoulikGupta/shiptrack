import { useState } from 'react';
import { updateShipment } from '../../api/shipments';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import ShipmentFields from './ShipmentFields';
import { FIELD_LABELS, SHIPMENT_FIELDS, focusFirstInvalid, validateShipment } from './shipmentRules';

function toFormValues(shipment) {
  return {
    origin: shipment.origin,
    destination: shipment.destination,
    consignee: shipment.consignee,
    weightKg: String(shipment.weightKg),
    expectedDeliveryDate: shipment.expectedDeliveryDate ?? '',
  };
}

// API values for a comparison with the saved shipment (and for sending).
function toApiValues(values) {
  return {
    origin: values.origin,
    destination: values.destination,
    consignee: values.consignee.trim(),
    weightKg: Number(values.weightKg),
    expectedDeliveryDate: values.expectedDeliveryDate || null, // empty clears the date
  };
}

// Fields whose saved value differs between two versions of the shipment, by label.
function changedFieldLabels(before, after) {
  const a = toApiValues(toFormValues(before));
  const b = toApiValues(toFormValues(after));
  return SHIPMENT_FIELDS.filter((field) => a[field] !== b[field]).map((field) => FIELD_LABELS[field]);
}

/**
 * Edit form on the Details tab (F-06). Sends only the fields that changed, plus the version the
 * form started from (A-03). If someone else saved in the meantime the API answers 409 STALE_VERSION
 * with the latest shipment: fields the user edited keep what they typed, the others show the latest
 * values, and the form says what changed, so the user reviews and decides whether to save again.
 * @param {{ shipment: object, onSaved: () => void, onCancel: (changedMeanwhile: boolean) => void }} props
 *   onCancel gets true when the shipment changed meanwhile, so the panel can reload it
 */
export default function EditShipmentForm({ shipment: initialShipment, onSaved, onCancel }) {
  // The version this form compares against and sends; replaced by the latest one after a 409.
  const [shipment, setShipment] = useState(initialShipment);
  const changedMeanwhile = shipment !== initialShipment;
  const idPrefix = `edit-${shipment.id}`;
  const idFor = (name) => `${idPrefix}-${name}`;
  const showToast = useToast();
  const [values, setValues] = useState(() => toFormValues(shipment));
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const dateChanged = values.expectedDeliveryDate !== (shipment.expectedDeliveryDate ?? '');
    const errors = validateShipment(values, { checkDateInPast: dateChanged });
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors, idFor);
      return;
    }

    const next = toApiValues(values);
    const saved = toApiValues(toFormValues(shipment));
    const changes = Object.fromEntries(SHIPMENT_FIELDS.filter((f) => next[f] !== saved[f]).map((f) => [f, next[f]]));
    if (Object.keys(changes).length === 0) {
      onCancel(changedMeanwhile); // nothing to save
      return;
    }

    setSubmitting(true);
    try {
      await updateShipment(shipment.id, { ...changes, version: shipment.version });
      showToast('Shipment updated');
      onSaved();
    } catch (error) {
      if (error.code === 'STALE_VERSION' && error.current) {
        const changed = changedFieldLabels(shipment, error.current);
        // Fields the user did not touch take the latest saved value; otherwise saving again would
        // quietly undo the other person's change. Fields the user edited keep what they typed.
        const before = toFormValues(shipment);
        const latest = toFormValues(error.current);
        setValues((typed) =>
          Object.fromEntries(
            Object.entries(typed).map(([name, value]) => [name, value === before[name] ? latest[name] : value]),
          ),
        );
        setShipment(error.current);
        setFormError(
          changed.length > 0
            ? `${error.message} Changed meanwhile: ${changed.join(', ')}.`
            : `${error.message} (Its status or history changed.)`,
        );
        setSubmitting(false);
        return;
      }
      const serverErrors = fieldErrorsFromApi(error);
      // 409 LOCKED_FIELD also names its field.
      if (error.status === 409 && error.details?.[0]) serverErrors[error.details[0].field] = error.message;
      setFieldErrors(serverErrors);
      focusFirstInvalid(serverErrors, idFor);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  return (
    <form className="edit-form" onSubmit={handleSubmit} noValidate aria-label="Edit shipment">
      <ShipmentFields
        idPrefix={idPrefix}
        values={values}
        errors={fieldErrors}
        onChange={handleChange}
        routeLocked={shipment.status !== 'created'}
      />
      {formError && (
        <p className="form-error" role="alert">
          {formError}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button" onClick={() => onCancel(changedMeanwhile)}>
          Cancel
        </button>
        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting && <span className="spinner" aria-hidden="true" />}
          {submitting ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
