// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(cleanup);

describe('ConfirmDialog', () => {
  it('renders nothing when closed', () => {
    render(
      <ConfirmDialog
        open={false}
        title="Delete this use?"
        message="Balances will be recalculated."
        confirmLabel="Delete use"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('renders an alertdialog with custom labels and invokes onConfirm on confirm click', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete this use?"
        message="Balances and amounts owed will be recalculated."
        confirmLabel="Delete use"
        cancelLabel="Keep"
        tone="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Delete this use?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('Balances and amounts owed will be recalculated.');

    await user.click(screen.getByRole('button', { name: 'Delete use' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('calls onCancel on Cancel button, Escape key, and backdrop click without calling onConfirm', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { container } = render(
      <ConfirmDialog
        open
        title="Cancel this session?"
        message="Everyone’s answers are removed."
        confirmLabel="Cancel session"
        cancelLabel="Keep"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Keep' }));
    await user.keyboard('{Escape}');
    await user.click(container.querySelector('.dialog-backdrop')!);

    expect(onCancel).toHaveBeenCalledTimes(3);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps focus on confirm button across parent re-renders, traps Tab inside the dialog, and restores focus on close', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <div>
        <button type="button">Trigger</button>
        <ConfirmDialog
          open={false}
          title="Delete this use?"
          message="Balances will be recalculated."
          confirmLabel="Delete use"
          cancelLabel="Keep"
          onConfirm={onConfirm}
          onCancel={() => {}}
        />
      </div>,
    );

    const trigger = screen.getByRole('button', { name: 'Trigger' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(
      <div>
        <button type="button">Trigger</button>
        <ConfirmDialog
          open
          title="Delete this use?"
          message="Balances will be recalculated."
          confirmLabel="Delete use"
          cancelLabel="Keep"
          onConfirm={onConfirm}
          onCancel={() => {}}
        />
      </div>,
    );

    const cancelBtn = screen.getByRole('button', { name: 'Keep' });
    const confirmBtn = screen.getByRole('button', { name: 'Delete use' });
    expect(cancelBtn).toHaveFocus();

    // Tab moves to confirm button, and Tab again wraps back to cancel button (never escaping to Trigger).
    await user.tab();
    expect(confirmBtn).toHaveFocus();

    // Parent re-render with a new inline onCancel arrow must not pull focus back to Cancel.
    rerender(
      <div>
        <button type="button">Trigger</button>
        <ConfirmDialog
          open
          title="Delete this use?"
          message="Balances will be recalculated."
          confirmLabel="Delete use"
          cancelLabel="Keep"
          onConfirm={onConfirm}
          onCancel={() => {}}
        />
      </div>,
    );
    expect(confirmBtn).toHaveFocus();

    await user.tab();
    expect(cancelBtn).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirmBtn).toHaveFocus();

    // Closing restores focus back to the element that triggered the dialog.
    rerender(
      <div>
        <button type="button">Trigger</button>
        <ConfirmDialog
          open={false}
          title="Delete this use?"
          message="Balances will be recalculated."
          confirmLabel="Delete use"
          cancelLabel="Keep"
          onConfirm={onConfirm}
          onCancel={() => {}}
        />
      </div>,
    );
    expect(trigger).toHaveFocus();
  });
});
