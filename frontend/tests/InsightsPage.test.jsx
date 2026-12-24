import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import InsightsPage from '../src/features/insights/InsightsPage';
import { getInsights } from '../src/api/insights';
import { ApiError } from '../src/api/client';
import { delayChartData, periodFor, readDays } from '../src/features/insights/insightsRules';
import { formatHours } from '../src/utils/format';

vi.mock('../src/api/insights', () => ({ getInsights: vi.fn() }));

const INSIGHTS = {
  from: '2026-09-23',
  to: '2026-12-21',
  onTime: { delivered: 120, withEta: 80, onTime: 60, percent: 75 },
  lanes: [
    { origin: 'Delhi', destination: 'Mumbai', shipments: 12, medianHours: 30, p90Hours: 77.8 },
    { origin: 'Pune', destination: 'Chennai', shipments: 4, medianHours: 14, p90Hours: 20 },
  ],
  hubDwell: [
    { hub: 'Pune', stays: 8, medianHours: 17 },
    { hub: 'Delhi', stays: 5, medianHours: 4 },
  ],
  delayTrend: [
    { weekStart: '2026-12-08', active: 10, delayed: 2, percent: 20 },
    { weekStart: '2026-12-15', active: 5, delayed: 0, percent: 0 },
  ],
};

function Location() {
  return <span data-testid="location">{useLocation().search}</span>;
}

function renderAt(path = '/insights') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <InsightsPage />
      <Location />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getInsights.mockResolvedValue({ data: INSIGHTS });
});

describe('Insights page (A-09)', () => {
  it('shows on-time %, the delay trend, lane times and hub dwell for the last 90 days', async () => {
    renderAt();

    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(getInsights).toHaveBeenCalledWith(periodFor(90));
    expect(screen.getByText(/60 of 80 delivered shipments with an expected date/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Delay rate per week/ })).toBeInTheDocument();
    const lanes = screen.getByRole('table', { name: /Busiest lanes/ });
    const delhi = within(lanes).getByRole('row', { name: /Delhi → Mumbai/ });
    expect(delhi).toHaveTextContent('12');
    expect(delhi).toHaveTextContent('30 h');
    expect(delhi).toHaveTextContent('3.2 days');
    expect(screen.getByText('Pune', { selector: '.hbars__label' })).toBeInTheDocument();
  });

  it('changes the period through the URL', async () => {
    renderAt();
    await screen.findByText('75%');

    await userEvent.selectOptions(screen.getByLabelText('Period'), 'Last 30 days');

    expect(screen.getByTestId('location')).toHaveTextContent('?days=30');
    expect(getInsights).toHaveBeenLastCalledWith(periodFor(30));
  });

  it('shows plain empty messages when the period has no data', async () => {
    getInsights.mockResolvedValue({
      data: {
        ...INSIGHTS,
        onTime: { delivered: 0, withEta: 0, onTime: 0, percent: null },
        lanes: [],
        hubDwell: [],
        delayTrend: [{ weekStart: '2026-12-15', active: 0, delayed: 0, percent: null }],
      },
    });
    renderAt('/insights?days=30');

    expect(await screen.findByText('No delivered shipments with an expected date in this period.')).toBeInTheDocument();
    expect(screen.getByText('No tracking events in this period.')).toBeInTheDocument();
    expect(screen.getByText('No deliveries with a transit time in this period.')).toBeInTheDocument();
    expect(screen.getByText('No two events in a row at the same hub in this period.')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    getInsights
      .mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }))
      .mockResolvedValueOnce({ data: INSIGHTS });
    renderAt();

    expect(await screen.findByText(/Could not load the insights. Cannot reach the server./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('75%')).toBeInTheDocument();
  });
});

describe('insights helpers', () => {
  it('reads only the offered periods from the URL', () => {
    expect(readDays(new URLSearchParams('days=365'))).toBe(365);
    expect(readDays(new URLSearchParams('days=7'))).toBe(90);
    expect(readDays(new URLSearchParams(''))).toBe(90);
  });

  it('builds an inclusive period ending today', () => {
    expect(periodFor(30, new Date(2026, 11, 21))).toEqual({ from: '2026-11-22', to: '2026-12-21' });
  });

  it('draws weeks without activity as 0', () => {
    expect(delayChartData([{ weekStart: '2026-12-15', percent: null }])).toEqual([{ date: '2026-12-15', count: 0 }]);
  });

  it('formats durations in hours, then days from 48 h', () => {
    expect(formatHours(14)).toBe('14 h');
    expect(formatHours(47.5)).toBe('47.5 h');
    expect(formatHours(77.8)).toBe('3.2 days');
  });
});
