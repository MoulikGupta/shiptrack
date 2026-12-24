// Partner API keys page (ADVANCED_TRACK A-15): list, create (key shown once), revoke; timeline credit.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../src/toast/ToastContext';
import ApiKeysPage from '../src/features/apiKeys/ApiKeysPage';
import Timeline from '../src/components/Timeline';
import { createApiKey, listApiKeys, revokeApiKey } from '../src/api/apiKeys';

vi.mock('../src/api/apiKeys', () => ({ listApiKeys: vi.fn(), createApiKey: vi.fn(), revokeApiKey: vi.fn() }));

const KEY = {
  id: 4,
  name: 'BlueDart integration',
  prefix: '1a2b3c4d',
  scopes: ['shipments:read', 'events:write'],
  createdBy: { id: 1, name: 'Asha Admin' },
  createdAt: '2026-12-20T04:30:00.000Z',
  lastUsedAt: null,
  revokedAt: null,
};
const REVOKED = { ...KEY, id: 3, name: 'Old carrier', prefix: '9f9f9f9f', revokedAt: '2026-12-19T04:30:00.000Z' };
const FULL_KEY = 'stk_5e6f7a8b_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

const renderPage = () =>
  render(
    <ToastProvider>
      <ApiKeysPage />
    </ToastProvider>,
  );

beforeEach(() => {
  listApiKeys.mockReset().mockResolvedValue({ data: [KEY, REVOKED] });
  createApiKey.mockReset();
  revokeApiKey.mockReset();
});

describe('ApiKeysPage', () => {
  it('lists keys by name and prefix only, with permissions and status', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'API keys' });
    const [, active, revoked] = within(table).getAllByRole('row');

    expect(active).toHaveTextContent('BlueDart integration');
    expect(active).toHaveTextContent('stk_1a2b3c4d_…');
    expect(active).toHaveTextContent('Read shipments, Add tracking events');
    expect(active).toHaveTextContent('Never');
    expect(within(active).getByRole('button', { name: 'Revoke BlueDart integration' })).toBeInTheDocument();
    expect(revoked).toHaveTextContent('Revoked');
    expect(within(revoked).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no keys', async () => {
    listApiKeys.mockResolvedValue({ data: [] });
    renderPage();

    expect(await screen.findByText(/No API keys yet/)).toBeInTheDocument();
  });

  it('creates a key and shows it once, then forgets it', async () => {
    const user = userEvent.setup();
    createApiKey.mockResolvedValue({ data: { ...KEY, id: 5, prefix: '5e6f7a8b', key: FULL_KEY } });
    renderPage();
    await screen.findByRole('table', { name: 'API keys' });

    await user.click(screen.getByRole('button', { name: 'New API key' }));
    const dialog = screen.getByRole('dialog', { name: 'New API key' });
    await user.type(within(dialog).getByLabelText('Name'), '  BlueDart integration ');
    await user.click(within(dialog).getByRole('checkbox', { name: /Add tracking events/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Read shipments/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Create key' }));

    expect(createApiKey).toHaveBeenCalledWith({
      name: 'BlueDart integration',
      scopes: ['shipments:read', 'events:write'],
    });
    const shown = await screen.findByRole('dialog', { name: 'Copy your new API key' });
    expect(within(shown).getByLabelText('API key')).toHaveValue(FULL_KEY);
    expect(listApiKeys).toHaveBeenCalledTimes(2); // the list reloads behind the dialog

    await user.click(within(shown).getByRole('button', { name: 'Done' }));
    expect(screen.queryByDisplayValue(FULL_KEY)).not.toBeInTheDocument();
  });

  it('asks for a name and at least one permission before sending', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table', { name: 'API keys' });

    await user.click(screen.getByRole('button', { name: 'New API key' }));
    await user.click(screen.getByRole('button', { name: 'Create key' }));

    expect(createApiKey).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(screen.getByText('Choose at least one permission')).toBeInTheDocument();
  });

  it('revokes a key after confirming', async () => {
    const user = userEvent.setup();
    revokeApiKey.mockResolvedValue(null);
    renderPage();
    await screen.findByRole('table', { name: 'API keys' });

    await user.click(screen.getByRole('button', { name: 'Revoke BlueDart integration' }));
    const dialog = screen.getByRole('dialog', { name: 'Revoke API key?' });
    expect(dialog).toHaveTextContent('stk_1a2b3c4d_…');
    await user.click(within(dialog).getByRole('button', { name: 'Revoke key' }));

    expect(revokeApiKey).toHaveBeenCalledWith(4);
    expect(await screen.findByText('BlueDart integration revoked')).toBeInTheDocument();
  });
});

describe('Timeline (A-15)', () => {
  it('says when a partner API key posted an event', () => {
    render(
      <Timeline
        events={[
          {
            id: 1,
            status: 'in_transit',
            location: 'Jaipur',
            remarks: null,
            eventTime: '2026-12-20T04:30:00.000Z',
            apiKey: { id: 4, name: 'BlueDart' },
          },
        ]}
      />,
    );

    expect(screen.getByText(/via API key BlueDart/)).toBeInTheDocument();
  });
});
