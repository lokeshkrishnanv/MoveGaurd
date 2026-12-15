import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';

afterEach(cleanup);

function DialogHarness({ onClose }: { onClose?: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open settings
      </button>
      <button type="button">Outside</button>
      <Dialog
        open={open}
        onClose={(reason) => {
          onClose?.(reason);
          setOpen(false);
        }}
        title="Camera settings"
        description="Choose how the camera is used."
        footer={
          <>
            <button type="button">Cancel</button>
            <button type="button">Save</button>
          </>
        }
      >
        <label>
          Distance
          <input defaultValue="2.5" />
        </label>
      </Dialog>
    </div>
  );
}

describe('<Dialog>', () => {
  it('is a labelled, described modal that takes focus on open', async () => {
    const user = userEvent.setup();
    const { container } = render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));

    const dialog = screen.getByRole('dialog', { name: 'Camera settings' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(describedBy && document.getElementById(describedBy)?.textContent).toBe('Choose how the camera is used.');
    // Initial focus skips the close button and lands on the first real control.
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Distance' }));
    // The page behind is inert while the dialog is open.
    expect(container.hasAttribute('inert')).toBe(true);
  });

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    const close = screen.getByRole('button', { name: 'Close' });
    const save = screen.getByRole('button', { name: 'Save' });

    save.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(save);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('closes on Escape and returns focus to the opener', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { container } = render(<DialogHarness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open settings' });
    await user.click(opener);
    expect(screen.getByRole('dialog')).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith('escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(container.hasAttribute('inert')).toBe(false);
  });

  it('closes from the close button and the backdrop, but not when not dismissible', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open onClose={onClose} title="Busy">
        <p>Working</p>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenLastCalledWith('close-button');

    const position = document.querySelector('.mg-dialog-position') as HTMLElement;
    await user.click(position);
    expect(onClose).toHaveBeenLastCalledWith('backdrop');

    onClose.mockClear();
    rerender(
      <Dialog open onClose={onClose} title="Busy" dismissible={false}>
        <p>Working</p>
      </Dialog>,
    );
    await user.keyboard('{Escape}');
    await user.click(position);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('<ConfirmDialog>', () => {
  it('requires the exact typed phrase and never confirms a destructive action with Enter', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        destructive
        title="Delete all data?"
        description="This cannot be undone."
        confirmLabel="Delete everything"
        confirmPhrase="DELETE"
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole('alertdialog', { name: 'Delete all data?' })).toBeTruthy();
    const phrase = screen.getByRole('textbox', { name: 'Type DELETE to confirm' });
    const confirm = screen.getByRole('button', { name: 'Delete everything' }) as HTMLButtonElement;
    expect(document.activeElement).toBe(phrase);
    expect(confirm.disabled).toBe(true);

    await user.type(phrase, 'delete');
    expect(confirm.disabled).toBe(true);

    await user.clear(phrase);
    await user.type(phrase, 'DELETE{Enter}');
    expect(confirm.disabled).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('starts on Cancel for destructive confirmations without a phrase', () => {
    render(<ConfirmDialog open destructive title="Remove device?" confirmLabel="Remove" onConfirm={() => {}} onCancel={() => {}} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('shows a busy state while the action runs and the error if it fails', async () => {
    const user = userEvent.setup();
    let reject: (reason: Error) => void = () => {};
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((_, r) => {
          reject = r;
        }),
    );
    const onCancel = vi.fn();
    render(
      <ConfirmDialog open title="Sync now?" confirmLabel="Sync" busyLabel="Syncing" onConfirm={onConfirm} onCancel={onCancel} />,
    );
    await user.click(screen.getByRole('button', { name: 'Sync' }));
    const busy = screen.getByRole('button', { name: 'Syncing' });
    expect(busy.getAttribute('aria-busy')).toBe('true');

    // Not dismissible while busy.
    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();

    await act(async () => {
      reject(new Error('The server did not respond.'));
    });
    expect(screen.getByRole('alert').textContent).toContain('The server did not respond.');
    expect(screen.getByRole('button', { name: 'Sync' }).getAttribute('aria-busy')).toBeNull();
  });
});
