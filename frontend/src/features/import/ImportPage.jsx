import { useState } from 'react';
import { Link } from 'react-router-dom';
import { checkImport, importShipments } from '../../api/shipments';
import { useIdempotencyKey } from '../../hooks/useIdempotencyKey';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useToast } from '../../toast/ToastContext';
import { saveFile } from '../../utils/download';
import ImportPreview from './ImportPreview';
import { IMPORT_INVALID_CODE, MAX_IMPORT_MB, MAX_IMPORT_ROWS, errorReportCsv, templateCsv } from './importRules';

const csvBlob = (text) => new Blob([text], { type: 'text/csv;charset=utf-8' });

/**
 * CSV bulk import (ADVANCED_TRACK A-06): download the template → choose a file → the server checks
 * it (dry run, nothing saved) → preview with problems marked → import all rows, or none.
 */
export default function ImportPage() {
  usePageTitle('Import shipments');
  const showToast = useToast();
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null); // dry-run result for `file`
  const [busy, setBusy] = useState(''); // '' | 'checking' | 'importing'
  const [error, setError] = useState('');
  const [imported, setImported] = useState(null);
  const [idempotencyKey, renewKey] = useIdempotencyKey();

  async function handleFileChosen(event) {
    const chosen = event.target.files[0];
    event.target.value = ''; // so choosing the same (fixed) file again still triggers a check
    if (!chosen) return;
    setFile(chosen);
    setCheck(null);
    setImported(null);
    setError('');
    renewKey(); // a new file is a new import
    setBusy('checking');
    try {
      setCheck((await checkImport(chosen)).data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleImport() {
    setBusy('importing');
    setError('');
    try {
      const { data } = await importShipments(file, idempotencyKey);
      setImported(data);
      setCheck(null);
      showToast(`Imported ${data.created} shipments`);
    } catch (err) {
      if (err.code === IMPORT_INVALID_CODE) {
        // Something changed since the check (e.g. a hub was deactivated): show the new problems.
        setCheck((previous) => ({ ...previous, errors: err.details, valid: 0 }));
      }
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const hasErrors = check?.errors.length > 0;
  return (
    <section className="import">
      <div className="page__header">
        <div>
          <h1 className="page__title">Import shipments</h1>
          <p className="page__subtitle">
            Add up to {MAX_IMPORT_ROWS} shipments from a CSV file ({MAX_IMPORT_MB} MB at most). Nothing is saved until
            every row is correct.
          </p>
        </div>
        <div className="page__actions">
          <Link to="/shipments" className="button">
            Back to shipments
          </Link>
        </div>
      </div>

      <div className="card import__steps">
        <div className="import__step">
          <h2 className="import__step-title">1. Get the template</h2>
          <p className="muted">
            Columns: origin, destination, consignee, weight_kg, expected_delivery_date (YYYY-MM-DD, may be empty).
            Origin and destination must be hub names.
          </p>
          <button
            type="button"
            className="button"
            onClick={() => saveFile(csvBlob(templateCsv()), 'shipments-template.csv')}
          >
            Download template
          </button>
        </div>
        <div className="import__step">
          <h2 className="import__step-title">2. Choose your file</h2>
          <div className="form-field">
            <label htmlFor="import-file">CSV file</label>
            <input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChosen}
              disabled={busy !== ''}
            />
          </div>
          {busy === 'checking' && (
            <p className="muted" role="status">
              <span className="spinner" aria-hidden="true" /> Checking {file?.name}…
            </p>
          )}
        </div>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {imported && (
        <div className="card import__done" role="status">
          <h2 className="import__step-title">Imported {imported.created} shipments</h2>
          <p>
            {imported.shipments[0].shipmentNo} to {imported.shipments.at(-1).shipmentNo}, each with status Created.
          </p>
          <Link to="/shipments" className="button button--primary">
            View shipments
          </Link>
        </div>
      )}

      {check && (
        <div className="card import__check">
          <h2 className="import__step-title">3. Check and import</h2>
          <p role="status">
            {file.name}: {check.total} rows · {check.valid} ready · {check.total - check.valid} with problems
          </p>
          <div className="import__actions">
            <button
              type="button"
              className="button button--primary"
              onClick={handleImport}
              disabled={hasErrors || busy !== ''}
            >
              {busy === 'importing' && <span className="spinner" aria-hidden="true" />}
              {busy === 'importing' ? 'Importing…' : `Import ${check.total} shipments`}
            </button>
            {hasErrors && (
              <button
                type="button"
                className="button"
                onClick={() => saveFile(csvBlob(errorReportCsv(check.errors)), 'import-errors.csv')}
              >
                Download error report
              </button>
            )}
          </div>
          {hasErrors && (
            <p className="muted">Fix the problems in your file, then choose it again. Nothing has been saved.</p>
          )}
          {check.rows && (
            <ImportPreview key={file.name + check.errors.length} rows={check.rows} errors={check.errors} />
          )}
        </div>
      )}
    </section>
  );
}
