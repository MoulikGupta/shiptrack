import { useState } from 'react';
import { createApiKey } from '../../api/apiKeys';
import FormField from '../../components/FormField';
import Modal from '../../components/Modal';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { SCOPE_OPTIONS, validateApiKey } from './apiKeyRules';

const NAME_ID = 'new-key-name';

/**
 * "New API key" dialog (A-15) in two steps: the form, then the key. The key is shown only here, once;
 * closing the dialog forgets it (it is never stored in the browser).
 * @param {{ onClose: () => void, onCreated: () => void }} props onCreated runs as soon as the key exists
 */
export default function CreateApiKeyModal({ onClose, onCreated }) {
  const showToast = useToast();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);

  const toggleScope = (value) =>
    setScopes((previous) => (previous.includes(value) ? previous.filter((s) => s !== value) : [...previous, value]));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validateApiKey({ name, scopes });
    setErrors(found);
    setFormError('');
    if (found.name) document.getElementById(NAME_ID)?.focus();
    if (Object.keys(found).length > 0) return;
    setSubmitting(true);
    try {
      // Same order as the options, whatever order they were ticked in.
      const ordered = SCOPE_OPTIONS.map((s) => s.value).filter((value) => scopes.includes(value));
      const { data } = await createApiKey({ name: name.trim(), scopes: ordered });
      setCreated(data);
      onCreated();
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setErrors(serverErrors);
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(created.key);
      showToast('API key copied');
    } catch {
      showToast('Copy failed: select the key and copy it by hand');
    }
  }

  if (created) {
    return (
      <Modal title="Copy your new API key" onClose={onClose}>
        <p>
          This is the only time the key for <strong>{created.name}</strong> is shown. Store it in the partner&apos;s
          secret store now; if it is lost, revoke it and create a new one.
        </p>
        <label className="api-key__label" htmlFor="new-key-value">
          API key
        </label>
        <input id="new-key-value" className="api-key__value" value={created.key} readOnly spellCheck={false} />
        <p className="muted">Send it in the X-API-Key header to /api/partner/… (see the API docs).</p>
        <div className="modal__actions">
          <button type="button" className="button" onClick={copyKey}>
            Copy key
          </button>
          <button type="button" className="button button--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="New API key" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id={NAME_ID}
          label="Name"
          hint="Who uses it, e.g. the carrier's integration"
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
        />
        <fieldset className="api-key__scopes" aria-describedby={errors.scopes ? 'new-key-scopes-error' : undefined}>
          <legend>Permissions</legend>
          {SCOPE_OPTIONS.map((scope) => (
            <label key={scope.value} className="api-key__scope">
              <input type="checkbox" checked={scopes.includes(scope.value)} onChange={() => toggleScope(scope.value)} />
              <span>
                {scope.label} <code>{scope.value}</code>
                <span className="muted api-key__scope-hint">{scope.hint}</span>
              </span>
            </label>
          ))}
          {errors.scopes && (
            <p id="new-key-scopes-error" className="form-field__error">
              {errors.scopes}
            </p>
          )}
        </fieldset>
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
            {submitting ? 'Creating…' : 'Create key'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
