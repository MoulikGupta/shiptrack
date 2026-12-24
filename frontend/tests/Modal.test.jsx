import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import Modal from '../src/components/Modal';

// Keyboard behaviour of the shared dialog (IMPLEMENTATION.md §7.4, §7.8; task T1.10).
function DialogDemo({ onClose = () => {} }) {
  const [open, setOpen] = useState(false);
  function close() {
    onClose();
    setOpen(false);
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      {open && (
        <Modal title="New shipment" onClose={close}>
          <label>
            Consignee
            <input />
          </label>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </Modal>
      )}
    </>
  );
}

async function openDialog(props) {
  render(<DialogDemo {...props} />);
  await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
  return screen.getByRole('dialog', { name: 'New shipment' });
}

describe('Modal keyboard behaviour', () => {
  it('moves focus to the first field when it opens', async () => {
    const dialog = await openDialog();

    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Consignee')).toHaveFocus();
  });

  it('keeps Tab inside the dialog in both directions', async () => {
    await openDialog();
    const field = screen.getByLabelText('Consignee');
    const cancel = screen.getByRole('button', { name: 'Cancel' });

    await userEvent.tab();
    expect(cancel).toHaveFocus();
    await userEvent.tab();
    expect(field).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(cancel).toHaveFocus();
  });

  it('closes on Escape and returns focus to the button that opened it', async () => {
    const onClose = vi.fn();
    await openDialog({ onClose });

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open dialog' })).toHaveFocus();
  });

  it('does not close when the backdrop is clicked', async () => {
    const onClose = vi.fn();
    const dialog = await openDialog({ onClose });

    await userEvent.click(dialog.parentElement);

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
