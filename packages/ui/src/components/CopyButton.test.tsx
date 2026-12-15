import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from './CopyButton';

// user-event installs its own clipboard stub, so these tests drive the button with fireEvent.
type ExecCommand = (command: string) => boolean;
const originalExec = (document as { execCommand?: ExecCommand }).execCommand;
let copiedViaFallback: string | null = null;

function setClipboard(value: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true, writable: true });
}

function setExecCommand(result: boolean) {
  (document as { execCommand?: ExecCommand }).execCommand = vi.fn((command: string) => {
    if (command === 'copy') copiedViaFallback = document.querySelector<HTMLTextAreaElement>('textarea[aria-hidden="true"]')?.value ?? null;
    return result;
  });
}

async function click(button: HTMLElement) {
  await act(async () => {
    fireEvent.click(button);
  });
}

beforeEach(() => {
  copiedViaFallback = null;
  setClipboard(undefined);
});

afterEach(() => {
  cleanup();
  (document as { execCommand?: ExecCommand }).execCommand = originalExec;
  setClipboard(undefined);
});

describe('<CopyButton>', () => {
  it('falls back to a hidden textarea and execCommand when the Clipboard API is unavailable', async () => {
    setExecCommand(true);
    const onCopied = vi.fn();
    render(<CopyButton text="Session link" label="Copy link" onCopied={onCopied} />);
    const button = screen.getByRole('button', { name: 'Copy link' });
    button.focus();
    await click(button);

    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(copiedViaFallback).toBe('Session link');
    expect(document.querySelector('textarea')).toBeNull(); // cleaned up
    expect(document.activeElement).toBe(button); // focus restored
    expect(onCopied).toHaveBeenCalledWith('fallback');
    expect(button.textContent).toContain('Copied');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied'));
  });

  it('uses the async Clipboard API when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    setExecCommand(true);
    const onCopied = vi.fn();
    render(<CopyButton text={() => 'Computed text'} onCopied={onCopied} />);
    await click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Computed text');
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(onCopied).toHaveBeenCalledWith('clipboard');
  });

  it('falls back when the Clipboard API rejects (permission denied)', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) });
    setExecCommand(true);
    const onCopied = vi.fn();
    render(<CopyButton text="Fallback please" onCopied={onCopied} />);
    await click(screen.getByRole('button', { name: 'Copy' }));
    expect(copiedViaFallback).toBe('Fallback please');
    expect(onCopied).toHaveBeenCalledWith('fallback');
  });

  it('says so, in words, when copying is impossible', async () => {
    setExecCommand(false);
    const onCopyError = vi.fn();
    render(<CopyButton text="Nope" onCopyError={onCopyError} />);
    const button = screen.getByRole('button', { name: 'Copy' });
    await click(button);
    expect(onCopyError).toHaveBeenCalled();
    expect(button.textContent).toContain('Copy failed');
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Could not copy. Select the text and copy it manually.'),
    );
  });

  it('icon-only variant changes its accessible name after copying', async () => {
    setExecCommand(true);
    render(<CopyButton text="x" label="Copy share link" iconOnly />);
    await click(screen.getByRole('button', { name: 'Copy share link' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
  });
});
