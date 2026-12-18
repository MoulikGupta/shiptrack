import { getStatus } from '../utils/status';

// Coloured square + text label: colour is never the only signal (IMPLEMENTATION.md §7.8).
export default function StatusBadge({ status }) {
  const { label, colorVar } = getStatus(status);

  return (
    <span className="status-badge" style={{ '--status-color': `var(${colorVar})` }}>
      {label}
    </span>
  );
}
