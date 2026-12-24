import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import ShipmentsPage from '../src/features/shipments/ShipmentsPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { exportShipmentsCsv, listShipments } from '../src/api/shipments';
import { saveFile } from '../src/utils/download';
import { ApiError } from '../src/api/client';

// Signed in as an admin: the only role that sees Export CSV (E-05).
vi.mock('../src/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, name: 'Asha', role: 'admin' } }) }));
vi.mock('../src/api/shipments', () => ({ listShipments: vi.fn(), exportShipmentsCsv: vi.fn() }));
vi.mock('../src/utils/download', () => ({ saveFile: vi.fn() }));

function renderAt(path) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <ShipmentsPage />
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listShipments.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
});

describe('Export CSV (E-05)', () => {
  it('downloads the shipments for the filters and sort on screen, without paging', async () => {
    const blob = new Blob(['x']);
    exportShipmentsCsv.mockResolvedValue({ blob, fileName: 'shipments-2026-12-21.csv' });
    renderAt('/shipments?q=Jaipur&status=delayed&sortBy=consignee&sortDir=asc&page=3');

    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));

    expect(exportShipmentsCsv).toHaveBeenCalledWith({
      q: 'Jaipur',
      status: 'delayed',
      sortBy: 'consignee',
      sortDir: 'asc',
    });
    expect(saveFile).toHaveBeenCalledWith(blob, 'shipments-2026-12-21.csv');
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  });

  it('shows the error in a toast when the export fails', async () => {
    exportShipmentsCsv.mockRejectedValue(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderAt('/shipments');

    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));

    expect(await screen.findByText('Export failed: Cannot reach the server.')).toBeInTheDocument();
    expect(saveFile).not.toHaveBeenCalled();
  });
});
