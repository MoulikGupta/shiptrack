import { useState } from 'react';
import { deleteWebhook } from '../../api/webhooks';
import Modal from '../../components/Modal';

/**
 * Confirm before deleting an endpoint (A-14): its queued deliveries are dropped and its history goes.
 * @param {{ endpoint: { id, url }, onClose: () => void, onDeleted: () => void }} props
 */
export default function DeleteWebhookDialog({ endpoint, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteWebhook(endpoint.id);
      onDeleted();
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  }

  return (
    <Modal title="Delete webhook endpoint?" onClose={onClose}>
      <p>
        <code>{endpoint.url}</code> will get no more deliveries. Queued deliveries and the delivery history are deleted
        with it. To pause it instead, turn it off.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button button--danger" onClick={handleDelete} disabled={deleting}>
          {deleting && <span className="spinner" aria-hidden="true" />}
          {deleting ? 'Deleting…' : 'Delete endpoint'}
        </button>
      </div>
    </Modal>
  );
}
