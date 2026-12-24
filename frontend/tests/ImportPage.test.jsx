import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ImportPage from '../src/features/import/ImportPage';
import { checkImport, importShipments } from '../src/api/shipments';
import { ApiError } from '../src/api/client';
import { saveFile } from '../src/utils/download';
import { ToastProvider } from '../src/toast/ToastContext';
import { errorReportCsv, templateCsv } from '../src/features/import/importRules';

vi.mock('../src/api/shipments', () => ({ checkImport: vi.fn(), importShipments: vi.fn() }));
vi.mock('../src/utils/download', () => ({ saveFile: vi.fn() }));

const values = (origin, destination, consignee, weight = '1', date = '') => ({
  origin,
  destination,
  consignee,
  weight_kg: weight,
  expected_delivery_date: date,
});
const CLEAN = {
  total: 2,
  valid: 2,
  errors: [],
  rows: [
    { row: 2, values: values('Delhi', 'Mumbai', 'Acme Traders') },
    { row: 3, values: values('Pune', 'Chennai', 'Bharat Foods', '20.5') },
  ],
};
const WITH_ERRORS = {
  total: 2,
  valid: 1,
  errors: [{ row: 3, field: 'destination', message: 'Destination "Atlantis" is not a known hub' }],
  rows: [
    { row: 2, values: values('Delhi', 'Mumbai', 'Acme Traders') },
    { row: 3, values: values('Delhi', 'Atlantis', 'Lost Co') },
  ],
};
const file = new File(['origin,destination\n'], 'december.csv', { type: 'text/csv' });

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <ImportPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

async function chooseFile() {
  await userEvent.upload(screen.getByLabelText('CSV file'), file);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CSV import page (A-06)', () => {
  it('downloads a template with the header and an example row', async () => {
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));

    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'shipments-template.csv');
    expect(templateCsv()).toBe(
      'origin,destination,consignee,weight_kg,expected_delivery_date\r\nDelhi,Mumbai,Acme Traders,12.5,\r\n',
    );
  });

  it('checks the chosen file, previews the rows and imports them all', async () => {
    checkImport.mockResolvedValue({ data: CLEAN });
    importShipments.mockResolvedValue({
      data: {
        created: 2,
        shipments: [
          { id: 1, shipmentNo: 'SHP-1301' },
          { id: 2, shipmentNo: 'SHP-1302' },
        ],
      },
    });
    renderPage();

    await chooseFile();

    expect(checkImport).toHaveBeenCalledWith(file);
    expect(await screen.findByText('december.csv: 2 rows · 2 ready · 0 with problems')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Rows in the file' });
    expect(within(table).getByText('Bharat Foods')).toBeInTheDocument();
    expect(within(table).getAllByText('Ready')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Import 2 shipments' }));

    expect(importShipments).toHaveBeenCalledWith(file, expect.any(String));
    expect(await screen.findByRole('heading', { name: 'Imported 2 shipments' })).toBeInTheDocument();
    expect(screen.getByText('SHP-1301 to SHP-1302, each with status Created.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View shipments' })).toHaveAttribute('href', '/shipments');
  });

  it('marks rows with problems, blocks the import and offers an error report', async () => {
    checkImport.mockResolvedValue({ data: WITH_ERRORS });
    renderPage();

    await chooseFile();

    expect(await screen.findByText('december.csv: 2 rows · 1 ready · 1 with problems')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 2 shipments' })).toBeDisabled();
    // Only the bad row is shown at first; the bad cell is marked.
    const table = screen.getByRole('table', { name: 'Rows in the file' });
    expect(within(table).queryByText('Acme Traders')).not.toBeInTheDocument();
    expect(within(table).getByText('Atlantis')).toHaveClass('import-preview__cell--error');
    expect(within(table).getByText('Destination "Atlantis" is not a known hub')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Show only rows with problems'));
    expect(within(table).getByText('Acme Traders')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Download error report' }));
    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'import-errors.csv');
  });

  it('writes the error report with spreadsheet formulas neutralised', () => {
    const report = errorReportCsv([{ row: 4, field: 'consignee', message: '=HYPERLINK("http://x")' }]);

    expect(report).toBe('row,column,problem\r\n4,consignee,"\'=HYPERLINK(""http://x"")"\r\n');
  });

  it('shows the new problems when the import is refused (422) and saves nothing', async () => {
    checkImport.mockResolvedValue({ data: CLEAN });
    importShipments.mockRejectedValue(
      new ApiError({
        status: 422,
        code: 'IMPORT_INVALID',
        message: '1 of 2 rows have errors; nothing was imported',
        details: [{ row: 2, field: 'origin', message: 'Origin "Delhi" is not a known hub' }],
      }),
    );
    renderPage();
    await chooseFile();
    await userEvent.click(await screen.findByRole('button', { name: 'Import 2 shipments' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('1 of 2 rows have errors; nothing was imported');
    expect(screen.getByText('Origin "Delhi" is not a known hub')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 2 shipments' })).toBeDisabled();
  });

  it('shows a problem with the whole file (400) as an alert', async () => {
    checkImport.mockRejectedValue(
      new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'The first row must be exactly these columns' }),
    );
    renderPage();

    await chooseFile();

    expect(await screen.findByRole('alert')).toHaveTextContent('The first row must be exactly these columns');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
