import { useState } from 'react';
import { revokeApiKey } from '../../api/apiKeys';
import Modal from '../../components/Modal';
import { maskedKey } from './apiKeyRules';

/**
 * Confirm before revoking (A-15): the partner's next request fails, and a revoked key cannot come back.
 * @param {{ apiKey: { id, name, prefix }, onClose: () => void, onRevoked: () => void }} props
 */
export default function RevokeApiKeyDialog({ apiKey, onClose, onRevoked }) {
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState(null);

  async function handleRevoke() {
    setRevoking(true);
    setError(null);
    try {
      await revokeApiKey(apiKey.id);
      onRevoked();
    } catch (err) {
      setError(err.message);
      setRevoking(false);
    }
  }

  return (
    <Modal title="Revoke API key?" onClose={onClose}>
      <p>
        <strong>{apiKey.name}</strong> (<code>{maskedKey(apiKey.prefix)}</code>) stops working at once. This cannot be
        undone; the partner will need a new key.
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
        <button type="button" className="button button--danger" onClick={handleRevoke} disabled={revoking}>
          {revoking && <span className="spinner" aria-hidden="true" />}
          {revoking ? 'Revoking…' : 'Revoke key'}
        </button>
      </div>
    </Modal>
  );
}
