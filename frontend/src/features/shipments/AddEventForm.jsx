import { useRef, useState } from 'react';
import { addEvent } from '../../api/shipments';
import FormField from '../../components/FormField';
import { useHubs } from '../../hubs/HubsContext';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { NEXT_STATUSES, getStatus } from '../../utils/status';

const REMARKS_MAX = 500;
const DELAY_REMARKS_MIN = 3;

/** @returns {Record<string, string>} F-07 §4 rules that can be checked in the browser */
export function validateEvent({ status, location, remarks }) {
  const errors = {};
  if (!status) errors.status = 'Choose a status.';
  if (!location) errors.location = 'Choose a location.';
  if (status === 'delayed' && remarks.trim().length < DELAY_REMARKS_MIN) {
    errors.remarks = `Explain the delay (at least ${DELAY_REMARKS_MIN} characters).`;
  }
  return errors;
}

/**
 * "Add event" form at the top of the Timeline tab (F-07). Only statuses allowed after the
 * shipment's current status are offered. Delivered shipments get a notice instead (F-05 §9).
 * @param {{ shipment: object, onAdded: () => void }} props
 */
export default function AddEventForm({ shipment, onAdded }) {
  const { hubs, loading: hubsLoading } = useHubs();
  const showToast = useToast();
  const options = NEXT_STATUSES[shipment.status] ?? [];
  const [values, setValues] = useState({ status: options[0] ?? '', location: shipment.currentLocation, remarks: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const remarksRef = useRef(null);

  if (options.length === 0) {
    return <p className="event-form__notice">Delivered. No more events can be added.</p>;
  }

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateEvent(values);
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) {
      if (errors.remarks) remarksRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await addEvent(shipment.id, {
        status: values.status,
        location: values.location,
        remarks: values.remarks.trim() || undefined,
      });
      showToast(`Event added to ${shipment.shipmentNo}`);
      onAdded();
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setFieldErrors(serverErrors);
      // 409 (someone else changed the status first) and other errors: show the server's message.
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  const idFor = (name) => `event-${shipment.id}-${name}`;

  return (
    <form className="event-form" onSubmit={handleSubmit} noValidate aria-label="Add tracking event">
      <div className="form-grid">
        <FormField id={idFor('status')} name="status" label="Status" as="select" value={values.status} onChange={handleChange} error={fieldErrors.status}>
          {options.map((status) => (
            <option key={status} value={status}>
              {getStatus(status).label}
            </option>
          ))}
        </FormField>
        <FormField id={idFor('location')} name="location" label="Location" as="select" value={values.location} onChange={handleChange} error={fieldErrors.location} disabled={hubsLoading}>
          {/* Keep the current location selectable even before the hub list has loaded. */}
          {!hubs.some((hub) => hub.name === values.location) && <option value={values.location}>{values.location}</option>}
          {hubs.map((hub) => (
            <option key={hub.id} value={hub.name}>
              {hub.name}
            </option>
          ))}
        </FormField>
      </div>
      <FormField
        ref={remarksRef}
        id={idFor('remarks')}
        name="remarks"
        label={values.status === 'delayed' ? 'Remarks (required for a delay)' : 'Remarks (optional)'}
        as="textarea"
        rows={2}
        maxLength={REMARKS_MAX}
        value={values.remarks}
        onChange={handleChange}
        error={fieldErrors.remarks}
      />
      {formError && (
        <p className="form-error" role="alert">
          {formError}
        </p>
      )}
      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting && <span className="spinner" aria-hidden="true" />}
        {submitting ? 'Adding…' : 'Add event'}
      </button>
    </form>
  );
}
