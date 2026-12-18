// Plain-language error with Retry; technical detail stays out of the UI (IMPLEMENTATION.md §7.5).
export default function ErrorState({ message = 'Something went wrong while loading this.', onRetry }) {
  return (
    <div className="state" role="alert">
      <p className="state__message">{message}</p>
      {onRetry && (
        <button type="button" className="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
