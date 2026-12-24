// Webhooks page (ADVANCED_TRACK A-14): endpoints, the signing secret shown once, deliveries, redelivery.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../src/toast/ToastContext';
import WebhooksPage from '../src/features/webhooks/WebhooksPage';
import { validateWebhook } from '../src/features/webhooks/webhookRules';
import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  redeliverWebhook,
  updateWebhook,
} from '../src/api/webhooks';
import { ApiError } from '../src/api/client';

vi.mock('../src/api/webhooks', () => ({
  listWebhooks: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  deleteWebhook: vi.fn(),
  listDeliveries: vi.fn(),
  redeliverWebhook: vi.fn(),
}));

const URL_OK = 'https://hooks.partner.example/shiptrack';
const ENDPOINT = {
  id: 2,
  url: URL_OK,
  events: ['event.added', 'shipment.created'],
  isActive: true,
  createdBy: { id: 1, name: 'Asha Admin' },
  createdAt: '2026-12-20T04:30:00.000Z',
  pendingCount: 1,
  failedCount: 1,
};
const DEAD = {
  id: 41,
  eventType: 'event.added',
  status: 'dead',
  attempts: 8,
  lastError: 'Receiver answered HTTP 500',
  lastStatusCode: 500,
  nextAttemptAt: '2026-12-20T05:00:00.000Z',
  deliveredAt: null,
  createdAt: '2026-12-20T04:40:00.000Z',
};
const QUEUED = { ...DEAD, id: 42, status: 'pending', attempts: 1, lastError: null, lastStatusCode: null };
// Built at run time so secret scanners do not mistake this fake value for a real signing secret.
const SECRET = `whsec_${'x'.repeat(43)}`;

const renderPage = () =>
  render(
    <ToastProvider>
      <WebhooksPage />
    </ToastProvider>,
  );

beforeEach(() => {
  listWebhooks.mockReset().mockResolvedValue({ data: [ENDPOINT] });
  createWebhook.mockReset();
  updateWebhook.mockReset().mockResolvedValue({ data: { ...ENDPOINT, isActive: false } });
  deleteWebhook.mockReset().mockResolvedValue(null);
  listDeliveries.mockReset().mockResolvedValue({ data: [QUEUED, DEAD], meta: { page: 1, pageSize: 20, total: 2 } });
  redeliverWebhook.mockReset().mockResolvedValue({ data: { ...DEAD, status: 'pending' } });
});

describe('WebhooksPage', () => {
  it('lists endpoints with their events, status and queue', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Webhook endpoints' });
    const [, row] = within(table).getAllByRole('row');

    expect(row).toHaveTextContent(URL_OK);
    expect(row).toHaveTextContent('event.added, shipment.created');
    expect(row).toHaveTextContent('On');
    expect(row).toHaveTextContent('1 / 1');
  });

  it('shows an empty state when there are no endpoints', async () => {
    listWebhooks.mockResolvedValue({ data: [] });
    renderPage();

    expect(await screen.findByText(/No webhook endpoints yet/)).toBeInTheDocument();
  });

  it('adds an endpoint and shows its signing secret once', async () => {
    const user = userEvent.setup();
    createWebhook.mockResolvedValue({ data: { ...ENDPOINT, id: 3, events: ['event.added'], secret: SECRET } });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Add endpoint' }));
    const dialog = screen.getByRole('dialog', { name: 'Add webhook endpoint' });
    await user.type(within(dialog).getByLabelText('URL'), URL_OK);
    await user.click(within(dialog).getByRole('checkbox', { name: /Tracking event added/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));

    expect(createWebhook).toHaveBeenCalledWith({ url: URL_OK, events: ['event.added'] });
    const shown = await screen.findByRole('dialog', { name: 'Copy the signing secret' });
    expect(within(shown).getByLabelText('Signing secret')).toHaveValue(SECRET);
    await user.click(within(shown).getByRole('button', { name: 'Done' }));
    expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument();
  });

  it('shows the server refusal of a private address on the URL field', async () => {
    const user = userEvent.setup();
    createWebhook.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'The URL points to a private or local address',
        details: [{ field: 'url', message: 'The URL points to a private or local address' }],
      }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Add endpoint' }));
    const dialog = screen.getByRole('dialog', { name: 'Add webhook endpoint' });
    await user.type(within(dialog).getByLabelText('URL'), 'https://10.0.0.8/x');
    await user.click(within(dialog).getByRole('checkbox', { name: /Shipment created/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));

    expect(await within(dialog).findByText('The URL points to a private or local address')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('URL')).toHaveFocus();
  });

  it('turns an endpoint off', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: `Turn off ${URL_OK}` }));

    expect(updateWebhook).toHaveBeenCalledWith(2, { isActive: false });
    expect(await screen.findByText('Endpoint turned off')).toBeInTheDocument();
  });

  it('deletes an endpoint after confirming', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: `Delete ${URL_OK}` }));
    await user.click(screen.getByRole('button', { name: 'Delete endpoint' }));

    expect(deleteWebhook).toHaveBeenCalledWith(2);
    expect(await screen.findByText('Endpoint deleted')).toBeInTheDocument();
  });

  it('shows deliveries and redelivers a failed one; queued ones show the next try', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: `Deliveries to ${URL_OK}` }));
    const table = await screen.findByRole('table', { name: `Deliveries to ${URL_OK}` });
    const [, queued, dead] = within(table).getAllByRole('row');

    expect(queued).toHaveTextContent('Queued');
    expect(queued).toHaveTextContent('Next try');
    expect(within(queued).queryByRole('button')).not.toBeInTheDocument();
    expect(dead).toHaveTextContent('Failed');
    expect(dead).toHaveTextContent('Receiver answered HTTP 500');
    await user.click(within(dead).getByRole('button', { name: 'Redeliver 41' }));
    expect(redeliverWebhook).toHaveBeenCalledWith(41);
    expect(await screen.findByText('Delivery 41 queued again')).toBeInTheDocument();
  });
});

describe('validateWebhook', () => {
  it('needs an https URL and at least one event', () => {
    expect(validateWebhook({ url: '', events: [] })).toEqual({
      url: 'Enter the URL',
      events: 'Choose at least one event',
    });
    expect(validateWebhook({ url: 'http://x.example', events: ['event.added'] })).toEqual({
      url: 'The URL must start with https://',
    });
    expect(validateWebhook({ url: ` ${URL_OK} `, events: ['event.added'] })).toEqual({});
  });
});
