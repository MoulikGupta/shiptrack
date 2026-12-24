import { useState } from 'react';
import { exportShipmentsCsv } from '../../api/shipments';
import { useToast } from '../../toast/ToastContext';
import { saveFile } from '../../utils/download';

/**
 * "Export CSV" on the Shipments list (E-05, admins only): downloads every shipment that matches
 * the current filters and sort. The server checks the role too (403).
 * @param {{ query: { q?, status?, from?, to?, sortBy?, sortDir? } }} props
 */
export default function ExportCsvButton({ query }) {
  const showToast = useToast();
  const [exporting, setExporting] = useState(false);

  async function handleClick() {
    setExporting(true);
    try {
      const { blob, fileName } = await exportShipmentsCsv(query);
      saveFile(blob, fileName);
    } catch (error) {
      showToast(`Export failed: ${error.message}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <button type="button" className="button" onClick={handleClick} disabled={exporting}>
      {exporting ? 'Exporting…' : 'Export CSV'}
    </button>
  );
}
