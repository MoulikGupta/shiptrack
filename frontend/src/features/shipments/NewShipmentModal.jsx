import { useState } from 'react';
import { createShipment } from '../../api/shipments';
import { KEY_REUSED_CODE, useIdempotencyKey } from '../../hooks/useIdempotencyKey';
import Modal from '../../components/Modal';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import ShipmentFields from './ShipmentFields';
import { focusFirstInvalid, validateShipment } from './shipmentRules';

const ID_PREFIX = 'new-shipment';
const idFor = (name) => `${ID_PREFIX}-${name}`;
const EMPTY_FORM = { origin: '', destination: '', consignee: '', weightKg: '', expectedDeliveryDate: '' };

/**
 * "New shipment" dialog (F-04). Calls onCreated with the new shipment after a successful save.
 * @param {{ onClose: () => void, onCreated: (shipment: object) => void }} props
 */
export default function NewShipmentModal({ onClose, onCreated }) {
  const [values, setValues] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, renewIdempotencyKey] = useIdempotencyKey();

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateShipment(values);
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors, idFor);
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await createShipment(
        {
          origin: values.origin,
          destination: values.destination,
          consignee: values.consignee.trim(),
          weightKg: Number(values.weightKg),
          expectedDeliveryDate: values.expectedDeliveryDate || undefined,
        },
        idempotencyKey,
      );
      onCreated(data);
    } catch (error) {
      if (error.code === KEY_REUSED_CODE) {
        // An earlier try was saved but its answer was lost; the details have changed since.
        renewIdempotencyKey();
        setFormError(
          'An earlier try may already have been saved. Check the shipments list, then save again if needed.',
        );
        setSubmitting(false);
        return;
      }
      const serverErrors = fieldErrorsFromApi(error);
      setFieldErrors(serverErrors);
      focusFirstInvalid(serverErrors, idFor);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  return (
    <Modal title="New shipment" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <ShipmentFields idPrefix={ID_PREFIX} values={values} errors={fieldErrors} onChange={handleChange} />

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <div className="modal__actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button button--primary" disabled={submitting}>
            {submitting && <span className="spinner" aria-hidden="true" />}
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
