import { useState } from 'react';
import { updateShipment } from '../../api/shipments';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import ShipmentFields from './ShipmentFields';
import { SHIPMENT_FIELDS, focusFirstInvalid, validateShipment } from './shipmentRules';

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

/**
 * Edit form on the Details tab (F-06). Sends only the fields that changed.
 * Origin/destination are locked once the status is no longer "created".
 * @param {{ shipment: object, onSaved: () => void, onCancel: () => void }} props
 */
export default function EditShipmentForm({ shipment, onSaved, onCancel }) {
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
      onCancel(); // nothing to save
      return;
    }

    setSubmitting(true);
    try {
      await updateShipment(shipment.id, changes);
      showToast('Shipment updated');
      onSaved();
    } catch (error) {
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
        <button type="button" className="button" onClick={onCancel}>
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
