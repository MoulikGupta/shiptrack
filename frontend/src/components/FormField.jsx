/**
 * Label + control + error message (IMPLEMENTATION.md §7.4, §7.6).
 * The label is always visible; the error is linked to the control with aria-describedby,
 * so screen readers read it when the field gets focus.
 * `as` picks the control: 'input' (default), 'select' (pass <option>s as children) or 'textarea'.
 * Other props (type, autoComplete, value, onChange, ref …) go straight to the control
 * (React 19 passes `ref` as a normal prop).
 */
export default function FormField({ id, label, error, hint, ref, as: Control = 'input', children, ...controlProps }) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <Control
        ref={ref}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...controlProps}
      >
        {children}
      </Control>
      {hint && (
        <p id={hintId} className="form-field__hint muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="form-field__error">
          {error}
        </p>
      )}
    </div>
  );
}
