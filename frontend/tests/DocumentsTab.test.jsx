import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DocumentsTab from '../src/features/shipments/DocumentsTab';
import { ToastProvider } from '../src/toast/ToastContext';
import { deleteDocument, getDownloadUrl, listDocuments, uploadDocument } from '../src/api/documents';
import { openDownloadLink } from '../src/utils/download';
import { ApiError } from '../src/api/client';
import { checkFile, MAX_DOCUMENTS_PER_SHIPMENT } from '../src/features/shipments/documentRules';

vi.mock('../src/api/documents', () => ({
  listDocuments: vi.fn(),
  uploadDocument: vi.fn(),
  getDownloadUrl: vi.fn(),
  deleteDocument: vi.fn(),
}));
vi.mock('../src/utils/download', () => ({ openDownloadLink: vi.fn() }));

const doc = (overrides) => ({
  id: 7,
  shipmentId: 1,
  fileName: 'invoice-1042.pdf',
  contentType: 'application/pdf',
  sizeBytes: 12698,
  uploadedBy: { id: 2, name: 'Omar Operator' },
  createdAt: '2026-12-20T05:00:00.000Z',
  ...overrides,
});

const pdf = (name = 'proof.pdf', size = 10) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });

function renderTab(canManage = true, delivered = false) {
  return render(
    <ToastProvider>
      <DocumentsTab shipmentId={1} canManage={canManage} delivered={delivered} />
    </ToastProvider>,
  );
}

const fileInput = () => document.querySelector('input[type="file"]');

beforeEach(() => {
  vi.clearAllMocks();
  listDocuments.mockResolvedValue({ data: [doc()] });
});

describe('Documents tab (E-04)', () => {
  it('lists each document with its size, uploader and date', async () => {
    renderTab();

    const item = await screen.findByRole('listitem');
    expect(item).toHaveTextContent('invoice-1042.pdf');
    expect(item).toHaveTextContent('12.4 KB');
    expect(item).toHaveTextContent('Omar Operator');
    expect(item.querySelector('time')).toHaveAttribute('title', '2026-12-20T05:00:00.000Z');
    expect(listDocuments).toHaveBeenCalledWith(1);
  });

  it('shows a plain empty message to viewers, without upload or delete', async () => {
    listDocuments.mockResolvedValue({ data: [] });
    renderTab(false);

    expect(await screen.findByText('No documents for this shipment.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument();
    expect(fileInput()).toBeNull();
  });

  it('lets a viewer download but not delete', async () => {
    renderTab(false);

    expect(await screen.findByRole('button', { name: 'Download invoice-1042.pdf' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the list cannot load', async () => {
    listDocuments.mockRejectedValueOnce(new ApiError({ status: 500, code: 'INTERNAL', message: 'Server down' }));
    renderTab();

    expect(await screen.findByText(/Could not load the documents. Server down/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('invoice-1042.pdf')).toBeInTheDocument();
  });

  it('downloads through a fresh signed link', async () => {
    getDownloadUrl.mockResolvedValue({ data: { url: '/api/documents/7/file?expires=1&signature=ab', expiresAt: 'x' } });
    renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Download invoice-1042.pdf' }));

    expect(getDownloadUrl).toHaveBeenCalledWith(7);
    expect(openDownloadLink).toHaveBeenCalledWith('/api/documents/7/file?expires=1&signature=ab');
  });

  it('shows a toast when the download link cannot be made', async () => {
    getDownloadUrl.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Document not found' }));
    renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Download invoice-1042.pdf' }));

    expect(await screen.findByText('Download failed: Document not found')).toBeInTheDocument();
    expect(openDownloadLink).not.toHaveBeenCalled();
  });

  it('uploads a chosen file, then reloads the list and confirms with a toast', async () => {
    uploadDocument.mockResolvedValue({ data: doc({ id: 8, fileName: 'proof.pdf' }) });
    renderTab();
    await screen.findByText('invoice-1042.pdf');
    listDocuments.mockResolvedValue({ data: [doc({ id: 8, fileName: 'proof.pdf' }), doc()] });

    const file = pdf();
    await userEvent.upload(fileInput(), file);

    expect(uploadDocument).toHaveBeenCalledWith(1, file, 'general');
    expect(await screen.findByText('Document uploaded')).toBeInTheDocument();
    expect(await screen.findByText('proof.pdf')).toBeInTheDocument();
  });

  it('marks proof-of-delivery documents and can upload one for a delivered shipment (A-12)', async () => {
    listDocuments.mockResolvedValue({ data: [doc({ id: 9, fileName: 'signature.png', kind: 'pod' }), doc()] });
    uploadDocument.mockResolvedValue({ data: doc({ id: 10, kind: 'pod' }) });
    renderTab(true, true);

    expect(await screen.findByText('Proof of delivery', { selector: '.doc-list__tag' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Proof of delivery'));
    const file = pdf('photo.pdf');
    await userEvent.upload(fileInput(), file);

    expect(uploadDocument).toHaveBeenCalledWith(1, file, 'pod');
    expect(await screen.findByText('Proof of delivery uploaded')).toBeInTheDocument();
  });

  it('offers the proof-of-delivery option only once the shipment is delivered', async () => {
    renderTab(true, false);
    await screen.findByText('invoice-1042.pdf');

    expect(screen.queryByLabelText('Proof of delivery')).not.toBeInTheDocument();
  });

  it('refuses a wrong file type before uploading', async () => {
    renderTab();
    await screen.findByText('invoice-1042.pdf');

    // applyAccept: false lets the test pick a file the picker would normally hide.
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(fileInput(), new File(['x'], 'notes.txt', { type: 'text/plain' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Only PDF, JPEG or PNG files can be uploaded.');
    expect(uploadDocument).not.toHaveBeenCalled();
  });

  it('shows the server error when an upload is refused', async () => {
    uploadDocument.mockRejectedValue(
      new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'The file content does not match its type' }),
    );
    renderTab();
    await screen.findByText('invoice-1042.pdf');

    await userEvent.upload(fileInput(), pdf());

    expect(await screen.findByRole('alert')).toHaveTextContent('The file content does not match its type');
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeEnabled();
  });

  it('disables upload when the shipment already has the maximum number of documents', async () => {
    const many = Array.from({ length: MAX_DOCUMENTS_PER_SHIPMENT }, (_, i) =>
      doc({ id: i + 1, fileName: `f${i}.pdf` }),
    );
    listDocuments.mockResolvedValue({ data: many });
    renderTab();

    expect(await screen.findByRole('button', { name: 'Upload file' })).toBeDisabled();
    expect(screen.getByText(/maximum of 20 documents/)).toBeInTheDocument();
  });

  it('asks before deleting and removes the document after confirming', async () => {
    deleteDocument.mockResolvedValue(null);
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete invoice-1042.pdf' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete document?' });
    expect(dialog).toHaveTextContent('invoice-1042.pdf');
    listDocuments.mockResolvedValue({ data: [] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(deleteDocument).toHaveBeenCalledWith(7);
    expect(await screen.findByText('Document deleted')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText(/No documents yet/)).toBeInTheDocument();
  });

  it('keeps the document when the delete is cancelled', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete invoice-1042.pdf' }));

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  it('shows the error inside the dialog when the delete fails', async () => {
    deleteDocument.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Not allowed' }));
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete invoice-1042.pdf' }));

    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Not allowed');
  });
});

describe('checkFile', () => {
  it('accepts a PDF, JPEG or PNG within the size limit', () => {
    expect(checkFile(pdf())).toBeNull();
    expect(checkFile(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(checkFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).toBeNull();
  });

  it('refuses an empty file and one over 5 MB', () => {
    expect(checkFile(pdf('empty.pdf', 0))).toBe('This file is empty.');
    expect(checkFile(pdf('big.pdf', 5 * 1024 * 1024 + 1))).toBe('This file is 5 MB; the limit is 5 MB.');
  });
});
