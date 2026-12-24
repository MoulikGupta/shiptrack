import { PROGRESS_STEPS, getProgressStep, getStatus } from '../utils/status';

/**
 * One bar per step: Created → In transit → Out for delivery → Delivered (IMPLEMENTATION.md §7.4).
 * Like the mockup, the bars carry no visible text; each step's label is still read by screen readers.
 * A delayed shipment shows a red bar at the step it reached.
 * @param {string} status current shipment status
 * @param {string} [delayedAt] for a delayed shipment: the last normal step it reached
 *   (the detail panel takes it from the latest non-delayed event). Defaults to in_transit.
 * @param {boolean} [compact] small decorative version for table rows (status is shown next to it in text)
 */
export default function StatusStepper({ status, delayedAt, compact = false }) {
  const isDelayed = status === 'delayed';
  const reached = getProgressStep(status, delayedAt);
  const className = `stepper${isDelayed ? ' stepper--delayed' : ''}${compact ? ' stepper--compact' : ''}`;

  return (
    <ol className={className} aria-label={compact ? undefined : 'Shipment progress'} aria-hidden={compact || undefined}>
      {PROGRESS_STEPS.map((step, index) => {
        const isCurrent = index === reached;
        const state = index < reached ? 'done' : isCurrent ? 'current' : 'todo';
        return (
          <li
            key={step}
            className={`stepper__step stepper__step--${state}`}
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span className="visually-hidden">
              {getStatus(step).label}
              {isCurrent && isDelayed && ' · Delayed'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
