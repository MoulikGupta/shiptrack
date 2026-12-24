import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StatusBadge from '../src/components/StatusBadge';
import StatusStepper from '../src/components/StatusStepper';
import Tabs from '../src/components/Tabs';
import Timeline from '../src/components/Timeline';
import ErrorState from '../src/components/ErrorState';
import EmptyState from '../src/components/EmptyState';
import { initials } from '../src/components/UserMenu';
import { ToastProvider, TOAST_DURATION_MS, useToast } from '../src/toast/ToastContext';

describe('StatusBadge', () => {
  it('shows the label, not the raw value', () => {
    render(<StatusBadge status="out_for_delivery" />);

    expect(screen.getByText('Out for delivery')).toBeInTheDocument();
  });

  it('falls back to the raw value for an unknown status', () => {
    render(<StatusBadge status="lost" />);

    expect(screen.getByText('lost')).toBeInTheDocument();
  });
});

describe('StatusStepper', () => {
  const currentStep = () => screen.getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step');

  it('marks the current step', () => {
    render(<StatusStepper status="in_transit" />);

    expect(currentStep()).toHaveTextContent('In transit');
  });

  it('flags a delayed shipment at the step it reached', () => {
    render(<StatusStepper status="delayed" delayedAt="out_for_delivery" />);

    expect(currentStep()).toHaveTextContent('Out for delivery · Delayed');
  });
});

describe('Tabs', () => {
  const TABS = [
    { id: 'timeline', label: 'Timeline' },
    { id: 'details', label: 'Details' },
    { id: 'documents', label: 'Documents' },
  ];

  function TabsHarness() {
    const [active, setActive] = useState('timeline');
    return (
      <Tabs tabs={TABS} activeId={active} onChange={setActive} label="Shipment sections">
        Panel: {active}
      </Tabs>
    );
  }

  it('switches panels on click', async () => {
    render(<TabsHarness />);

    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));

    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel: details');
  });

  it('moves with arrow keys, wrapping around, and keeps focus on the active tab', async () => {
    render(<TabsHarness />);
    screen.getByRole('tab', { name: 'Timeline' }).focus();

    await userEvent.keyboard('{ArrowLeft}');

    const documents = screen.getByRole('tab', { name: 'Documents' });
    expect(documents).toHaveAttribute('aria-selected', 'true');
    expect(documents).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Timeline' })).toHaveFocus();
  });
});

describe('ErrorState and EmptyState', () => {
  it('calls onRetry from the Retry button', async () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Could not load." onRetry={onRetry} />);

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load.');
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows the empty message and action', () => {
    render(<EmptyState message="No shipments match these filters." action={<a href="/shipments">Clear filters</a>} />);

    expect(screen.getByText('No shipments match these filters.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toBeInTheDocument();
  });
});

describe('Toast', () => {
  function ToastButton() {
    const showToast = useToast();
    return <button onClick={() => showToast('Shipment SHP-1031 created')}>Save</button>;
  }

  it('announces the message and hides it after 2.6 seconds', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastButton />
      </ToastProvider>,
    );

    act(() => screen.getByRole('button', { name: 'Save' }).click());
    expect(screen.getByRole('status')).toHaveTextContent('Shipment SHP-1031 created');

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    vi.useRealTimers();
  });
});

describe('UserMenu initials', () => {
  it('takes the first letters of the first and last word', () => {
    expect(initials('Moulik Gupta')).toBe('MG');
    expect(initials('Asha K Rao')).toBe('AR');
    expect(initials('admin')).toBe('A');
    expect(initials('  ')).toBe('?');
  });
});

describe('Timeline', () => {
  it('shows who received a delivery (A-12)', () => {
    render(
      <Timeline
        events={[
          {
            id: 2,
            status: 'delivered',
            location: 'Mumbai',
            remarks: null,
            recipientName: 'Meera Iyer',
            eventTime: '2026-12-20T05:00:00.000Z',
          },
          {
            id: 1,
            status: 'created',
            location: 'Delhi',
            remarks: null,
            recipientName: null,
            eventTime: '2026-12-19T05:00:00.000Z',
          },
        ]}
      />,
    );

    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('received by Meera Iyer');
    expect(items[1]).not.toHaveTextContent('received by');
  });
});
