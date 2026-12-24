import FormField from '../../components/FormField';
import { useHubs } from '../../hubs/HubsContext';
import { CONSIGNEE_MAX, todayString } from './shipmentRules';

/**
 * The five shipment fields, shared by the New shipment dialog and the Edit form.
 * @param {{ idPrefix: string, values: object, errors: object, onChange: Function, routeLocked?: boolean }} props
 *   routeLocked: origin/destination cannot change after the shipment has left (F-06)
 */
export default function ShipmentFields({ idPrefix, values, errors, onChange, routeLocked = false }) {
  const { hubs, loading: hubsLoading, error: hubsError, reload: reloadHubs } = useHubs();
  const lockHint = routeLocked ? 'Locked after the shipment has left its origin.' : undefined;

  const field = (name) => ({ id: `${idPrefix}-${name}`, name, value: values[name], onChange, error: errors[name] });

  const hubOptions = (current) => (
    <>
      <option value="">{hubsLoading ? 'Loading hubs…' : 'Choose a hub'}</option>
      {/* Keep the saved value selectable even if the hub list has not loaded. */}
      {current && !hubs.some((hub) => hub.name === current) && <option value={current}>{current}</option>}
      {hubs.map((hub) => (
        <option key={hub.id} value={hub.name}>
          {hub.name}
        </option>
      ))}
    </>
  );

  return (
    <>
      {hubsError && (
        <p className="form-error" role="alert">
          Could not load the hub list.{' '}
          <button type="button" className="button" onClick={reloadHubs}>
            Retry
          </button>
        </p>
      )}
      <div className="form-grid">
        <FormField
          {...field('origin')}
          label="Origin"
          as="select"
          disabled={hubsLoading || routeLocked}
          hint={lockHint}
        >
          {hubOptions(values.origin)}
        </FormField>
        <FormField
          {...field('destination')}
          label="Destination"
          as="select"
          disabled={hubsLoading || routeLocked}
          hint={lockHint}
        >
          {hubOptions(values.destination)}
        </FormField>
      </div>
      <FormField {...field('consignee')} label="Consignee" autoComplete="organization" maxLength={CONSIGNEE_MAX} />
      <div className="form-grid">
        <FormField {...field('weightKg')} label="Weight (kg)" inputMode="decimal" />
        <FormField
          {...field('expectedDeliveryDate')}
          label="Expected delivery (optional)"
          type="date"
          min={todayString()}
        />
      </div>
    </>
  );
}
