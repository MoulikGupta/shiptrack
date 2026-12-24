import { useState } from 'react';
import { clearRoutePlan, saveRoutePlan } from '../../api/shipments';
import FormField from '../../components/FormField';
import { useHubs } from '../../hubs/HubsContext';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { MAX_STOPS, fromLocalInputValue, initialStops, insertStopBeforeLast, validateStops } from './routeRules';

/**
 * Route planner on the Details tab (A-16, admins and operators). The origin and destination are fixed;
 * stops in between can be added (before the destination) and removed. Saving sends the whole plan.
 * @param {{ shipment: object, onSaved: () => void, onCancel: () => void }} props
 */
export default function RoutePlanForm({ shipment, onSaved, onCancel }) {
  const { hubs } = useHubs();
  const showToast = useToast();
  const [stops, setStops] = useState(() => initialStops(shipment));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const last = stops.length - 1;
  const idFor = (index, field) => `route-${shipment.id}-${index}-${field}`;

  const update = (index, field, value) =>
    setStops((previous) => previous.map((stop, i) => (i === index ? { ...stop, [field]: value } : stop)));

  // Focus the first field with an error, as the other forms do.
  function focusFirst(found) {
    const [first] = Object.keys(found);
    if (!first) return;
    const [, index, field] = first.split('.');
    document.getElementById(idFor(index, field === 'hub' ? 'hub' : 'time'))?.focus();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validateStops(stops);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length > 0) {
      focusFirst(found);
      return;
    }
    setBusy(true);
    try {
      await saveRoutePlan(
        shipment.id,
        stops.map((stop) => ({ hub: stop.hub, plannedArrival: fromLocalInputValue(stop.time) })),
      );
      showToast('Route saved');
      onSaved();
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setErrors(serverErrors);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      focusFirst(serverErrors);
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    try {
      await clearRoutePlan(shipment.id);
      showToast('Route removed');
      onSaved();
    } catch (error) {
      setFormError(error.message);
      setBusy(false);
    }
  }

  const usedHubs = new Set(stops.map((stop) => stop.hub));
  return (
    <form className="route-form" onSubmit={handleSubmit} noValidate aria-label="Plan route">
      <p className="muted route-form__intro">
        Times are in your local time. The prediction shifts the rest of the plan by how late the shipment runs.
      </p>
      <ol className="route-form__stops">
        {stops.map((stop, index) => {
          const fixed = index === 0 || index === last;
          const timeError = errors[`stops.${index}.plannedArrival`];
          return (
            <li key={index} className="route-form__stop">
              {fixed ? (
                <div className="form-field">
                  <span className="route-form__fixed-label">{index === 0 ? 'Origin' : 'Destination'}</span>
                  <p className="route-form__fixed" id={idFor(index, 'hub')}>
                    {stop.hub}
                  </p>
                  {errors[`stops.${index}.hub`] && <p className="form-field__error">{errors[`stops.${index}.hub`]}</p>}
                </div>
              ) : (
                <FormField
                  id={idFor(index, 'hub')}
                  label={`Stop ${index + 1} hub`}
                  as="select"
                  value={stop.hub}
                  error={errors[`stops.${index}.hub`]}
                  onChange={(event) => update(index, 'hub', event.target.value)}
                >
                  <option value="">Choose a hub</option>
                  {hubs
                    .filter((hub) => hub.name === stop.hub || !usedHubs.has(hub.name))
                    .map((hub) => (
                      <option key={hub.name} value={hub.name}>
                        {hub.name}
                      </option>
                    ))}
                </FormField>
              )}
              <FormField
                id={idFor(index, 'time')}
                label={
                  index === 0
                    ? `Planned departure from ${stop.hub}`
                    : `Planned arrival at ${stop.hub || `stop ${index + 1}`}`
                }
                type="datetime-local"
                value={stop.time}
                error={timeError}
                onChange={(event) => update(index, 'time', event.target.value)}
              />
              {!fixed && (
                <button
                  type="button"
                  className="button route-form__remove"
                  onClick={() => setStops((previous) => previous.filter((_, i) => i !== index))}
                  aria-label={`Remove stop ${index + 1}${stop.hub ? `, ${stop.hub}` : ''}`}
                >
                  Remove
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="button"
        onClick={() => setStops(insertStopBeforeLast)}
        disabled={stops.length >= MAX_STOPS}
      >
        Add stop
      </button>
      {formError && (
        <p className="form-error" role="alert">
          {formError}
        </p>
      )}
      <div className="modal__actions">
        {shipment.route && (
          <button type="button" className="button route-form__clear" onClick={handleRemove} disabled={busy}>
            Remove route
          </button>
        )}
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? 'Saving…' : 'Save route'}
        </button>
      </div>
    </form>
  );
}
