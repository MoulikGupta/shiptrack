import { useState } from 'react';
import { createWebhook } from '../../api/webhooks';
import FormField from '../../components/FormField';
import Modal from '../../components/Modal';
import { useToast } from '../../toast/ToastContext';
import { fieldErrorsFromApi } from '../../utils/formErrors';
import { EVENT_OPTIONS, validateWebhook } from './webhookRules';

const URL_ID = 'new-webhook-url';

/**
 * "Add endpoint" dialog (A-14) in two steps: the form, then the signing secret, shown only here, once.
 * @param {{ onClose: () => void, onCreated: () => void }} props
 */
export default function CreateWebhookModal({ onClose, onCreated }) {
  const showToast = useToast();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);

  const toggle = (value) =>
    setEvents((previous) => (previous.includes(value) ? previous.filter((e) => e !== value) : [...previous, value]));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validateWebhook({ url, events });
    setErrors(found);
    setFormError('');
    if (found.url) document.getElementById(URL_ID)?.focus();
    if (Object.keys(found).length > 0) return;
    setSubmitting(true);
    try {
      const ordered = EVENT_OPTIONS.map((e) => e.value).filter((value) => events.includes(value));
      const { data } = await createWebhook({ url: url.trim(), events: ordered });
      setCreated(data);
      onCreated();
    } catch (error) {
      const serverErrors = fieldErrorsFromApi(error);
      setErrors(serverErrors);
      if (serverErrors.url) document.getElementById(URL_ID)?.focus();
      if (Object.keys(serverErrors).length === 0) setFormError(error.message);
      setSubmitting(false);
    }
  }

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(created.secret);
      showToast('Signing secret copied');
    } catch {
      showToast('Copy failed: select the secret and copy it by hand');
    }
  }

  if (created) {
    return (
      <Modal title="Copy the signing secret" onClose={onClose}>
        <p>
          The receiver at <code>{created.url}</code> uses this secret to check that a request really comes from
          ShipTrack: <code>X-ShipTrack-Signature</code> is <code>sha256=</code> plus the HMAC-SHA256 of the body. It is
          shown only now.
        </p>
        <label className="api-key__label" htmlFor="new-webhook-secret">
          Signing secret
        </label>
        <input id="new-webhook-secret" className="api-key__value" value={created.secret} readOnly spellCheck={false} />
        <div className="modal__actions">
          <button type="button" className="button" onClick={copySecret}>
            Copy secret
          </button>
          <button type="button" className="button button--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Add webhook endpoint" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id={URL_ID}
          label="URL"
          type="url"
          hint="https only; private and local addresses are refused"
          autoComplete="off"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          error={errors.url}
        />
        <fieldset className="api-key__scopes" aria-describedby={errors.events ? 'new-webhook-events-error' : undefined}>
          <legend>Events</legend>
          {EVENT_OPTIONS.map((option) => (
            <label key={option.value} className="api-key__scope">
              <input type="checkbox" checked={events.includes(option.value)} onChange={() => toggle(option.value)} />
              <span>
                {option.label} <code>{option.value}</code>
              </span>
            </label>
          ))}
          {errors.events && (
            <p id="new-webhook-events-error" className="form-field__error">
              {errors.events}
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
            {submitting ? 'Adding…' : 'Add endpoint'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
