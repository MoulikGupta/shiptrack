// Explains why nothing is shown and what to do next (IMPLEMENTATION.md §7.5).
export default function EmptyState({ message, action }) {
  return (
    <div className="state">
      <p className="state__message">{message}</p>
      {action}
    </div>
  );
}
