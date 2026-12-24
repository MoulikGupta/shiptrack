import { useState } from 'react';
import { deleteDocument } from '../../api/documents';
import Modal from '../../components/Modal';

/**
 * Confirm dialog before a document is deleted (E-04). Deleting removes the file for good, so it
 * always asks first. The server checks the role too (403).
 * @param {{ document: { id: number, fileName: string }, onClose: () => void, onDeleted: () => void }} props
 */
export default function DeleteDocumentDialog({ document, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteDocument(document.id);
      onDeleted();
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  }

  return (
    <Modal title="Delete document?" onClose={onClose}>
      <p>
        <strong className="doc-dialog__name">{document.fileName}</strong> will be deleted for everyone. This cannot be
        undone.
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
        {/* Disabled while the request runs, so a double click sends one delete. */}
        <button type="button" className="button button--danger" onClick={handleDelete} disabled={deleting}>
          {deleting && <span className="spinner" aria-hidden="true" />}
          Delete
        </button>
      </div>
    </Modal>
  );
}
