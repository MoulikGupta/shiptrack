import { useCallback, useRef, useState } from 'react';
import { getDownloadUrl, listDocuments, uploadDocument } from '../../api/documents';
import { useApi } from '../../hooks/useApi';
import { useToast } from '../../toast/ToastContext';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import Skeleton from '../../components/Skeleton';
import DeleteDocumentDialog from './DeleteDocumentDialog';
import { ACCEPT, DOCUMENT_KINDS, MAX_DOCUMENTS_PER_SHIPMENT, MAX_FILE_BYTES, checkFile } from './documentRules';
import { openDownloadLink } from '../../utils/download';
import { formatDateTime, formatFileSize } from '../../utils/format';

/**
 * Documents tab of the shipment panel (IMPLEMENTATION.md E-04): the shipment's files, newest first.
 * Everyone can download; operators and admins (`canManage`) also upload and delete.
 * On a delivered shipment an upload can be marked as proof of delivery (A-12).
 * @param {{ shipmentId: number, canManage: boolean, delivered?: boolean }} props
 */
export default function DocumentsTab({ shipmentId, canManage, delivered = false }) {
  const fetchDocuments = useCallback(() => listDocuments(shipmentId), [shipmentId]);
  const { data, loading, error, reload } = useApi(fetchDocuments);
  const documents = data?.data ?? [];
  const showToast = useToast();

  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [asProof, setAsProof] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const full = documents.length >= MAX_DOCUMENTS_PER_SHIPMENT;

  async function handleFileChosen(event) {
    const file = event.target.files[0];
    // Clear the picker so choosing the same file again (e.g. after an error) still fires a change.
    event.target.value = '';
    if (!file) return;
    const problem = checkFile(file);
    setUploadError(problem);
    if (problem) return;

    setUploading(true);
    try {
      const kind = delivered && asProof ? DOCUMENT_KINDS.POD : DOCUMENT_KINDS.GENERAL;
      await uploadDocument(shipmentId, file, kind);
      showToast(kind === DOCUMENT_KINDS.POD ? 'Proof of delivery uploaded' : 'Document uploaded');
      reload();
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
    }
  }

  // Ask for a fresh signed link on every click: a link only works for 5 minutes.
  async function handleDownload(document) {
    setDownloadingId(document.id);
    try {
      const { data: link } = await getDownloadUrl(document.id);
      openDownloadLink(link.url);
    } catch (err) {
      showToast(`Download failed: ${err.message}`);
    } finally {
      setDownloadingId(null);
    }
  }

  function handleDeleted() {
    setConfirmingDelete(null);
    showToast('Document deleted');
    reload();
  }

  let list;
  if (error && !data) {
    list = <ErrorState message={`Could not load the documents. ${error.message}`} onRetry={reload} />;
  } else if (loading && !data) {
    list = (
      <div aria-busy="true">
        <span className="visually-hidden">Loading documents…</span>
        <Skeleton height={44} />
      </div>
    );
  } else if (documents.length === 0) {
    list = (
      <EmptyState
        message={
          canManage ? 'No documents yet. Upload an invoice or proof of pickup.' : 'No documents for this shipment.'
        }
      />
    );
  } else {
    list = (
      <ul className="doc-list">
        {documents.map((document) => (
          <li key={document.id} className="doc-list__item">
            <div className="doc-list__text">
              <span className="doc-list__name truncate" title={document.fileName}>
                {document.fileName}
              </span>
              {document.kind === DOCUMENT_KINDS.POD && <span className="doc-list__tag">Proof of delivery</span>}
              <span className="doc-list__meta muted">
                {formatFileSize(document.sizeBytes)} · {document.uploadedBy.name} ·{' '}
                <time dateTime={document.createdAt} title={document.createdAt}>
                  {formatDateTime(document.createdAt)}
                </time>
              </span>
            </div>
            {/* Each button's name includes the file name, so a screen reader can tell the rows apart. */}
            <div className="doc-list__actions">
              <button
                type="button"
                className="button"
                onClick={() => handleDownload(document)}
                disabled={downloadingId === document.id}
                aria-label={`Download ${document.fileName}`}
              >
                Download
              </button>
              {canManage && (
                <button
                  type="button"
                  className="button"
                  onClick={() => setConfirmingDelete(document)}
                  aria-label={`Delete ${document.fileName}`}
                >
                  Delete
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="documents">
      {/* Viewers never see the upload control (E-04); the server also refuses them (403). */}
      {canManage && (
        <div className="doc-upload">
          <input ref={fileInputRef} type="file" accept={ACCEPT} hidden onChange={handleFileChosen} />
          <button
            type="button"
            className="button button--primary"
            onClick={() => fileInputRef.current.click()}
            disabled={uploading || full}
          >
            {uploading && <span className="spinner" aria-hidden="true" />}
            {uploading ? 'Uploading…' : 'Upload file'}
          </button>
          {delivered && (
            <label className="doc-upload__option">
              <input type="checkbox" checked={asProof} onChange={(event) => setAsProof(event.target.checked)} />
              Proof of delivery
            </label>
          )}
          <span className="form-field__hint">
            {full
              ? `This shipment has the maximum of ${MAX_DOCUMENTS_PER_SHIPMENT} documents. Delete one to add another.`
              : `PDF, JPEG or PNG, up to ${formatFileSize(MAX_FILE_BYTES)}.`}
          </span>
        </div>
      )}
      {uploadError && (
        <p className="form-error" role="alert">
          {uploadError}
        </p>
      )}
      {list}
      {confirmingDelete && (
        <DeleteDocumentDialog
          document={confirmingDelete}
          onClose={() => setConfirmingDelete(null)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}
