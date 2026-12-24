import { useState } from 'react';
import { createUser } from '../../api/users';
import { ROLES, ROLE_LABELS } from '../../auth/roles';
import FormField from '../../components/FormField';
import Modal from '../../components/Modal';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { PASSWORD_MAX, PASSWORD_MIN, validateNewUser } from './userRules';

const FIELDS = ['name', 'email', 'password', 'role'];
const idFor = (field) => `new-user-${field}`;
const EMPTY_FORM = { name: '', email: '', password: '', role: ROLES.OPERATOR };

function focusFirstInvalid(errors) {
  const first = FIELDS.find((field) => errors[field]);
  if (first) document.getElementById(idFor(first))?.focus();
}

/**
 * "Create user" dialog (F-02). Calls onCreated with the new user after a successful save.
 * @param {{ onClose: () => void, onCreated: (user: object) => void }} props
 */
export default function CreateUserModal({ onClose, onCreated }) {
  const [values, setValues] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (event) => setValues((previous) => ({ ...previous, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateNewUser(values);
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors);
      return;
    }

    // The button stays disabled until the request ends, so a double click creates one user (F-02 §9).
    setSubmitting(true);
    try {
      const { data } = await createUser({ ...values, name: values.name.trim(), email: values.email.trim() });
      onCreated(data);
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setFieldErrors(serverErrors);
      focusFirstInvalid(serverErrors);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  return (
    <Modal title="Create user" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <FormField
            id={idFor('name')}
            name="name"
            label="Name"
            autoComplete="off"
            value={values.name}
            onChange={handleChange}
            error={fieldErrors.name}
          />
          <FormField
            id={idFor('email')}
            name="email"
            type="email"
            label="Email"
            autoComplete="off"
            value={values.email}
            onChange={handleChange}
            error={fieldErrors.email}
          />
          <FormField
            id={idFor('password')}
            name="password"
            type="password"
            label="Password"
            autoComplete="new-password"
            hint={`${PASSWORD_MIN}–${PASSWORD_MAX} characters, with at least one letter and one digit.`}
            value={values.password}
            onChange={handleChange}
            error={fieldErrors.password}
          />
          <FormField
            id={idFor('role')}
            name="role"
            as="select"
            label="Role"
            value={values.role}
            onChange={handleChange}
            error={fieldErrors.role}
          >
            {Object.values(ROLES).map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </FormField>
        </div>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <div className="modal__actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button button--primary" disabled={submitting}>
            {submitting && <span className="spinner" aria-hidden="true" />}
            {submitting ? 'Saving…' : 'Create user'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
