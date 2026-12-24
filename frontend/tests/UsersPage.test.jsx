import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import UsersPage from '../src/features/users/UsersPage';
import { ToastProvider } from '../src/toast/ToastContext';
import { createUser, listUsers, updateUser } from '../src/api/users';
import { ApiError } from '../src/api/client';
import { validateNewUser } from '../src/features/users/userRules';

const ADMIN = {
  id: 1,
  name: 'Moulik Admin',
  email: 'admin@shiptrack.local',
  role: 'admin',
  isActive: true,
  lastLoginAt: '2026-12-17T08:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
};
const NINA = {
  id: 7,
  name: 'Nina Rao',
  email: 'nina@shiptrack.local',
  role: 'operator',
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-12-10T00:00:00.000Z',
};
const OLD = {
  id: 8,
  name: 'Old Viewer',
  email: 'old@shiptrack.local',
  role: 'viewer',
  isActive: false,
  lastLoginAt: null,
  createdAt: '2026-12-10T00:00:00.000Z',
};

vi.mock('../src/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, name: 'Moulik Admin', role: 'admin' } }),
}));
vi.mock('../src/api/users', () => ({ listUsers: vi.fn(), createUser: vi.fn(), updateUser: vi.fn() }));

function renderPage() {
  return render(
    <ToastProvider>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </ToastProvider>,
  );
}

const rowFor = async (name) => (await screen.findByText(name, { selector: '.users__name' })).closest('tr');

beforeEach(() => {
  vi.mocked(listUsers)
    .mockReset()
    .mockResolvedValue({ data: [ADMIN, NINA, OLD] });
  vi.mocked(createUser).mockReset();
  vi.mocked(updateUser).mockReset();
});

describe('UsersPage', () => {
  it('lists users with role, status and last sign-in', async () => {
    renderPage();

    const nina = await rowFor('Nina Rao');
    expect(within(nina).getByText('Operator', { selector: '.role-badge' })).toBeInTheDocument();
    expect(within(nina).getByText('Never')).toBeInTheDocument();
    expect(within(await rowFor('Old Viewer')).getByText('Deactivated')).toBeInTheDocument();
  });

  it('gives your own row no actions', async () => {
    renderPage();

    const me = await rowFor('Moulik Admin');
    expect(within(me).getByText('This is you')).toBeInTheDocument();
    expect(within(me).queryByRole('button')).not.toBeInTheDocument();
    expect(within(me).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('changes a role and reloads the list', async () => {
    vi.mocked(updateUser).mockResolvedValue({ data: { ...NINA, role: 'viewer' } });
    renderPage();

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Role for Nina Rao' }), 'viewer');

    expect(updateUser).toHaveBeenCalledWith(7, { role: 'viewer' });
    expect(await screen.findByText('Nina Rao is now Viewer')).toBeInTheDocument();
    await waitFor(() => expect(listUsers).toHaveBeenCalledTimes(2));
  });

  it('deactivates and reactivates', async () => {
    vi.mocked(updateUser).mockResolvedValue({ data: {} });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Nina Rao' }));
    expect(updateUser).toHaveBeenCalledWith(7, { isActive: false });
    await userEvent.click(screen.getByRole('button', { name: 'Reactivate Old Viewer' }));
    expect(updateUser).toHaveBeenCalledWith(8, { isActive: true });
  });

  it('shows the server message when a change is refused', async () => {
    vi.mocked(updateUser).mockRejectedValue(
      new ApiError({ status: 409, code: 'CONFLICT', message: 'At least one active admin must remain' }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Nina Rao' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not update Nina Rao: At least one active admin must remain',
    );
  });

  it('shows one error with Retry when the list cannot load', async () => {
    vi.mocked(listUsers).mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await rowFor('Nina Rao')).toBeInTheDocument();
  });
});

describe('Create user', () => {
  async function openDialog() {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Create user' }));
    return screen.getByRole('dialog', { name: 'Create user' });
  }

  async function fill(dialog, { name = 'Ravi Kumar', email = 'ravi@shiptrack.local', password = 'secret123' } = {}) {
    await userEvent.type(within(dialog).getByLabelText('Name'), name);
    await userEvent.type(within(dialog).getByLabelText('Email'), email);
    await userEvent.type(within(dialog).getByLabelText('Password'), password);
  }

  it('creates a user once, even on a double click, then closes and refreshes', async () => {
    let finish;
    vi.mocked(createUser).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const dialog = await openDialog();
    await fill(dialog);
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'viewer');

    const save = within(dialog).getByRole('button', { name: 'Create user' });
    await userEvent.dblClick(save);
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(createUser).toHaveBeenCalledWith({
      name: 'Ravi Kumar',
      email: 'ravi@shiptrack.local',
      password: 'secret123',
      role: 'viewer',
    });
    finish({ data: { ...NINA, id: 9, name: 'Ravi Kumar' } });

    expect(await screen.findByText('User Ravi Kumar created')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(listUsers).toHaveBeenCalledTimes(2));
  });

  it('shows a duplicate email under the email field', async () => {
    vi.mocked(createUser).mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'A user with this email already exists',
        details: [{ field: 'email', message: 'A user with this email already exists' }],
      }),
    );
    const dialog = await openDialog();
    await fill(dialog);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));

    const email = within(dialog).getByLabelText('Email');
    expect(await within(dialog).findByText('A user with this email already exists')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveFocus();
  });

  it('checks fields before sending', async () => {
    const dialog = await openDialog();
    await fill(dialog, { password: 'letters-only' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));

    expect(within(dialog).getByText('Password needs at least one digit')).toBeInTheDocument();
    expect(createUser).not.toHaveBeenCalled();
  });
});

describe('validateNewUser', () => {
  const ok = { name: 'Ravi', email: 'ravi@x.in', password: 'secret123', role: 'viewer' };

  it.each([
    [{ name: ' R ' }, 'name', 'Name must be 2–100 characters'],
    [{ email: '' }, 'email', 'Email is required'],
    [{ email: 'ravi@' }, 'email', 'Enter a valid email address'],
    [{ password: 'a1' }, 'password', 'Password must be 8–72 characters'],
    [{ password: `a1${'x'.repeat(71)}` }, 'password', 'Password must be 8–72 characters'],
    [{ password: '12345678' }, 'password', 'Password needs at least one letter'],
  ])('rejects %o', (change, field, message) => {
    expect(validateNewUser({ ...ok, ...change })[field]).toBe(message);
  });

  it('accepts valid input', () => {
    expect(validateNewUser(ok)).toEqual({});
  });
});
