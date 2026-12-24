import { useRef, useState } from 'react';
import { changePassword } from '../../api/auth';
import FormField from '../../components/FormField';
import { passwordProblem } from '../users/userRules';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

/** @returns {Record<string, string>} problems that can be found before asking the server */
export function validatePasswordChange({ currentPassword, newPassword, confirmPassword }) {
  const errors = {};
  if (!currentPassword) errors.currentPassword = 'Enter your current password';
  const problem = passwordProblem(newPassword);
  if (problem) errors.newPassword = problem;
  else if (newPassword === currentPassword) errors.newPassword = 'Choose a password different from the current one';
  if (confirmPassword !== newPassword) errors.confirmPassword = 'The two new passwords do not match';
  return errors;
}

/**
 * Change password (A-11), for every role. The server checks the current password and signs out the
 * user's other sessions (other browsers, other devices); this one stays signed in.
 */
export default function ChangePasswordPage() {
  const showToast = useToast();
  const [values, setValues] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const currentRef = useRef(null);
  const newRef = useRef(null);
  const confirmRef = useRef(null);

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  // Puts the cursor on the first field with a problem, so a keyboard user lands on it.
  function focusFirst(errors) {
    const fields = [
      ['currentPassword', currentRef],
      ['newPassword', newRef],
      ['confirmPassword', confirmRef],
    ];
    fields.find(([name]) => errors[name])?.[1].current?.focus();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validatePasswordChange(values);
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) {
      focusFirst(errors);
      return;
    }
    setSaving(true);
    try {
      await changePassword(values);
      setValues(EMPTY);
      showToast('Password changed. Your other sessions were signed out.');
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setFieldErrors(serverErrors);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      else focusFirst(serverErrors);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="account">
      <div className="page__header">
        <div>
          <h1 className="page__title">Change password</h1>
          <p className="page__subtitle">You stay signed in here. Every other browser or device is signed out.</p>
        </div>
      </div>
      <form className="card account__form" onSubmit={handleSubmit} noValidate aria-label="Change password">
        <FormField
          ref={currentRef}
          id="currentPassword"
          name="currentPassword"
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={values.currentPassword}
          onChange={handleChange}
          error={fieldErrors.currentPassword}
        />
        <FormField
          ref={newRef}
          id="newPassword"
          name="newPassword"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="8–72 characters, with at least one letter and one digit."
          value={values.newPassword}
          onChange={handleChange}
          error={fieldErrors.newPassword}
        />
        <FormField
          ref={confirmRef}
          id="confirmPassword"
          name="confirmPassword"
          label="Repeat new password"
          type="password"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={handleChange}
          error={fieldErrors.confirmPassword}
        />
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="button button--primary" disabled={saving}>
          {saving && <span className="spinner" aria-hidden="true" />}
          {saving ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  );
}
