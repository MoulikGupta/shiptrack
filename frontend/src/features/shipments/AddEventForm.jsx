import { useRef, useState } from 'react';
import { uploadDocument } from '../../api/documents';
import { addEvent } from '../../api/shipments';
import { KEY_REUSED_CODE, useIdempotencyKey } from '../../hooks/useIdempotencyKey';
import FormField from '../../components/FormField';
import { useHubs } from '../../hubs/HubsContext';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { NEXT_STATUSES, getStatus } from '../../utils/status';
import { ACCEPT, DOCUMENT_KINDS, checkFile } from './documentRules';

const REMARKS_MAX = 500;
const DELAY_REMARKS_MIN = 3;
const RECIPIENT_MIN = 2;
const RECIPIENT_MAX = 120;

/** @returns {Record<string, string>} F-07 §4 and A-12 rules that can be checked in the browser */
export function validateEvent({ status, location, remarks, recipientName = '' }) {
  const errors = {};
  if (!status) errors.status = 'Choose a status.';
  if (!location) errors.location = 'Choose a location.';
  if (status === 'delayed' && remarks.trim().length < DELAY_REMARKS_MIN) {
    errors.remarks = `Explain the delay (at least ${DELAY_REMARKS_MIN} characters).`;
  }
  if (status === 'delivered' && recipientName.trim().length < RECIPIENT_MIN) {
    errors.recipientName = `Enter who received it (at least ${RECIPIENT_MIN} characters).`;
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
  const [values, setValues] = useState({
    status: options[0] ?? '',
    location: shipment.currentLocation,
    remarks: '',
    recipientName: '',
  });
  // Proof of delivery (A-12): an optional photo or signature, uploaded after the delivered event.
  const [podFile, setPodFile] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // The panel remounts this form after each new event, so every event gets its own key.
  const [idempotencyKey, renewIdempotencyKey] = useIdempotencyKey();
  const remarksRef = useRef(null);
  const recipientRef = useRef(null);
  const delivering = values.status === 'delivered';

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
      if (errors.recipientName) recipientRef.current?.focus();
      else if (errors.remarks) remarksRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await addEvent(
        shipment.id,
        {
          status: values.status,
          location: values.location,
          remarks: values.remarks.trim() || undefined,
          recipientName: delivering ? values.recipientName.trim() : undefined,
        },
        idempotencyKey,
      );
      showToast(delivering ? await uploadProof() : `Event added to ${shipment.shipmentNo}`);
      onAdded();
    } catch (error) {
      if (error.code === KEY_REUSED_CODE) {
        renewIdempotencyKey();
        setFormError(
          'An earlier try may already have been saved. Check the timeline, then add the event again if needed.',
        );
        setSubmitting(false);
        return;
      }
      const serverErrors = fieldErrorsFromApi(error);
      setFieldErrors(serverErrors);
      // 409 (someone else changed the status first) and other errors: show the server's message.
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  // The delivery is already saved; a failed upload must not hide that, so it only changes the message.
  async function uploadProof() {
    if (!podFile) return `${shipment.shipmentNo} delivered`;
    try {
      await uploadDocument(shipment.id, podFile, DOCUMENT_KINDS.POD);
      return `${shipment.shipmentNo} delivered, proof of delivery saved`;
    } catch (error) {
      return `${shipment.shipmentNo} delivered, but the proof file was not saved (${error.message}). Add it in the Documents tab.`;
    }
  }

  function handlePodChosen(event) {
    const file = event.target.files[0] ?? null;
    const problem = file && checkFile(file);
    setFieldErrors((previous) => ({ ...previous, podFile: problem || undefined }));
    setPodFile(problem ? null : file);
  }

  const idFor = (name) => `event-${shipment.id}-${name}`;

  return (
    <form className="event-form" onSubmit={handleSubmit} noValidate aria-label="Add tracking event">
      <div className="form-grid">
        <FormField
          id={idFor('status')}
          name="status"
          label="Status"
          as="select"
          value={values.status}
          onChange={handleChange}
          error={fieldErrors.status}
        >
          {options.map((status) => (
            <option key={status} value={status}>
              {getStatus(status).label}
            </option>
          ))}
        </FormField>
        <FormField
          id={idFor('location')}
          name="location"
          label="Location"
          as="select"
          value={values.location}
          onChange={handleChange}
          error={fieldErrors.location}
          disabled={hubsLoading}
        >
          {/* Keep the current location selectable even before the hub list has loaded. */}
          {!hubs.some((hub) => hub.name === values.location) && (
            <option value={values.location}>{values.location}</option>
          )}
          {hubs.map((hub) => (
            <option key={hub.id} value={hub.name}>
              {hub.name}
            </option>
          ))}
        </FormField>
      </div>
      {delivering && (
        <div className="form-grid">
          <FormField
            ref={recipientRef}
            id={idFor('recipientName')}
            name="recipientName"
            label="Received by"
            autoComplete="off"
            maxLength={RECIPIENT_MAX}
            value={values.recipientName}
            onChange={handleChange}
            error={fieldErrors.recipientName}
          />
          <FormField
            id={idFor('podFile')}
            name="podFile"
            label="Photo or signature (optional)"
            type="file"
            accept={ACCEPT}
            onChange={handlePodChosen}
            error={fieldErrors.podFile}
            hint="PDF, JPEG or PNG. Saved as proof of delivery."
          />
        </div>
      )}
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
