import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import NotificationBell, { badgeText } from '../src/components/NotificationBell';
import { getDashboardSummary } from '../src/api/dashboard';

vi.mock('../src/api/dashboard', () => ({ getDashboardSummary: vi.fn() }));

const summary = (delayed, needsAttention) => ({ data: { totals: { delayed }, needsAttention } });
const delayedItem = (id, remarks = null) => ({
  id,
  shipmentNo: `SHP-${1000 + id}`,
  origin: 'Bengaluru',
  destination: 'Jaipur',
  remarks,
});

function CurrentUrl() {
  const location = useLocation();
  return <output aria-label="Current URL">{location.pathname + location.search}</output>;
}

function renderBell() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <NotificationBell />
      <p>Outside</p>
      <Routes>
        <Route path="*" element={<CurrentUrl />} />
      </Routes>
    </MemoryRouter>,
  );
}

const currentUrl = () => screen.getByRole('status', { name: 'Current URL' }).textContent;

describe('NotificationBell', () => {
  beforeEach(() => {
    getDashboardSummary.mockReset();
  });

  it('names the real delayed count on the bell', async () => {
    getDashboardSummary.mockResolvedValue(summary(23, [delayedItem(1)]));
    renderBell();

    const bell = await screen.findByRole('button', { name: 'Notifications: 23 delayed shipments' });
    expect(bell).toHaveTextContent('23');
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('hides the badge when nothing is delayed', async () => {
    getDashboardSummary.mockResolvedValue(summary(0, []));
    renderBell();

    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }));

    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveTextContent('');
    expect(screen.getByText('Nothing is delayed right now.')).toBeInTheDocument();
  });

  it('opens a list of delayed shipments with remarks and "View all N"', async () => {
    getDashboardSummary.mockResolvedValue(summary(7, [delayedItem(1, 'Truck breakdown'), delayedItem(2)]));
    renderBell();

    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));

    const panel = await screen.findByRole('region', { name: 'Delayed shipments' });
    expect(screen.getByRole('button', { name: /Notifications/ })).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveTextContent('Truck breakdown');
    expect(screen.getByRole('link', { name: 'SHP-1001' })).toHaveAttribute('href', '/shipments/1');
    expect(screen.getByRole('link', { name: 'View all 7' })).toHaveAttribute('href', '/shipments?status=delayed');
  });

  it('closes after following a link inside it', async () => {
    getDashboardSummary.mockResolvedValue(summary(1, [delayedItem(1)]));
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));

    await userEvent.click(await screen.findByRole('link', { name: 'View all 1' }));

    expect(currentUrl()).toBe('/shipments?status=delayed');
    expect(screen.queryByRole('region', { name: 'Delayed shipments' })).not.toBeInTheDocument();
  });

  it('Escape closes it and returns focus to the bell', async () => {
    getDashboardSummary.mockResolvedValue(summary(1, [delayedItem(1)]));
    renderBell();
    const bell = await screen.findByRole('button', { name: /Notifications/ });
    await userEvent.click(bell);

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('region', { name: 'Delayed shipments' })).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('a click outside closes it', async () => {
    getDashboardSummary.mockResolvedValue(summary(1, [delayedItem(1)]));
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));

    await userEvent.click(screen.getByText('Outside'));

    expect(screen.queryByRole('region', { name: 'Delayed shipments' })).not.toBeInTheDocument();
  });

  it('shows an error with Retry when loading fails', async () => {
    getDashboardSummary.mockRejectedValue(new Error('network down'));
    renderBell();
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load notifications.');

    getDashboardSummary.mockResolvedValue(summary(2, [delayedItem(1)]));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'SHP-1001' })).toBeInTheDocument();
  });

  it('caps the badge text at 99+', () => {
    expect(badgeText(5)).toBe('5');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(1284)).toBe('99+');
  });
});
