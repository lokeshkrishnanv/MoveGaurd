import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './Button';
import { Dialog } from './Dialog';
import { ErrorBoundary, errorDetailsText } from './ErrorBoundary';
import { LoadingScreen } from './LoadingScreen';
import { OfflineIndicator } from './OfflineIndicator';
import { ProgressBar } from './ProgressBar';
import { SkipLink } from './SkipLink';
import { Steps } from './Steps';
import { ToastProvider, useToast } from './Toast';
import { Tooltip } from './Tooltip';

afterEach(cleanup);

describe('<ErrorBoundary>', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs caught errors
  });
  afterEach(() => consoleError.mockRestore());

  function Harness({ initial = true }: { initial?: boolean }) {
    const [broken, setBroken] = useState(initial);
    function Child() {
      if (broken) throw new Error('Chart data was empty');
      return <p>Chart ready</p>;
    }
    return (
      <ErrorBoundary onReset={() => setBroken(false)}>
        <Child />
      </ErrorBoundary>
    );
  }

  it('shows a calm, announced fallback and recovers on retry', async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    render(
      <ErrorBoundary onError={onError}>
        <Harness />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole('alert');
    expect(screen.getByRole('heading', { name: 'This part of MoveGuard stopped working' })).toBeTruthy();
    expect(alert.textContent).not.toContain('at Child'); // no stack trace
    expect(screen.getByRole('button', { name: 'Copy error details' })).toBeTruthy();
    expect(onError).not.toHaveBeenCalled(); // the inner boundary handled it

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Chart ready')).toBeTruthy();
  });

  it('copies only the error message', async () => {
    const exec = vi.fn((_command: string) => true);
    let copied = '';
    (document as { execCommand?: unknown }).execCommand = (command: string) => {
      copied = document.querySelector('textarea')?.value ?? '';
      return exec(command);
    };
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true, writable: true });
    render(<Harness />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy error details' }));
    });
    expect(exec).toHaveBeenCalledWith('copy');
    expect(copied).toBe('Chart data was empty');
    expect(errorDetailsText(new Error('x'.repeat(900)))).toHaveLength(501);
  });

  it('resets when a reset key changes and supports a custom fallback', () => {
    function Thrower(): never {
      throw new Error('boom');
    }
    const { rerender } = render(
      <ErrorBoundary resetKeys={['/a']} fallback={({ error }) => <p>Custom: {error.message}</p>}>
        <Thrower />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Custom: boom')).toBeTruthy();
    rerender(
      <ErrorBoundary resetKeys={['/b']} fallback={({ error }) => <p>Custom: {error.message}</p>}>
        <p>Next page</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('Next page')).toBeTruthy();
  });
});

describe('<OfflineIndicator>', () => {
  let online = true;
  beforeEach(() => {
    online = true;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  });

  function goOffline(next: boolean) {
    act(() => {
      online = !next;
      window.dispatchEvent(new Event(next ? 'offline' : 'online'));
    });
  }

  it('announces going offline and coming back', () => {
    vi.useFakeTimers();
    try {
      render(<OfflineIndicator onlineDuration={3000} />);
      act(() => vi.advanceTimersByTime(0));
      const region = screen.getByRole('status');
      expect(region.getAttribute('aria-live')).toBe('polite');
      expect(region.textContent).toBe('');

      goOffline(true);
      expect(region.textContent).toContain('You are offline.');

      goOffline(false);
      expect(region.textContent).toBe('Back online');
      act(() => vi.advanceTimersByTime(3100));
      expect(region.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be previewed inline', () => {
    render(<OfflineIndicator position="inline" online={false} offlineMessage="Offline. Your results are saved on this device." />);
    expect(screen.getByRole('status').textContent).toBe('Offline. Your results are saved on this device.');
  });
});

describe('loading and progress', () => {
  it('LoadingScreen shows status text and no progress bar unless progress is measurable', () => {
    const { rerender } = render(<LoadingScreen status="Loading the pose model" />);
    expect(screen.getByRole('status').textContent).toBe('Loading the pose model');
    expect(screen.queryByRole('progressbar')).toBeNull();
    rerender(<LoadingScreen status="Loading the pose model" value={3} max={12} valueText="3 MB of 12 MB" progressLabel="Model download" />);
    const bar = screen.getByRole('progressbar', { name: 'Model download' });
    expect(bar.getAttribute('aria-valuenow')).toBe('3');
    expect(bar.getAttribute('aria-valuemax')).toBe('12');
    expect(bar.getAttribute('aria-valuetext')).toBe('3 MB of 12 MB');
  });

  it('ProgressBar clamps its value', () => {
    render(<ProgressBar label="Reps" value={9} max={5} />);
    const bar = screen.getByRole('progressbar', { name: 'Reps' });
    expect(bar.getAttribute('aria-valuenow')).toBe('5');
    expect(bar.getAttribute('aria-valuetext')).toBe('100%');
  });

  it('Steps marks the current step and speaks every state', () => {
    render(
      <Steps
        current={1}
        steps={[
          { id: 'a', label: 'Setup' },
          { id: 'b', label: 'Squats' },
          { id: 'c', label: 'Results' },
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Assessment progress' });
    const items = Array.from(list.querySelectorAll('li'));
    expect(items.map((li) => li.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(items.map((li) => li.textContent)).toEqual(['Completed: Setup', '2Current step: Squats', '3Not started: Results']);
  });
});

describe('buttons and links', () => {
  it('Button loading keeps focus, shows words, sets aria-busy and ignores clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading loadingText="Saving" onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Saving' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('Button with href renders a link; IconButton is named by its label', () => {
    render(
      <>
        <Button href="/privacy">Privacy policy</Button>
        <Button href="https://example.org" target="_blank">
          External
        </Button>
        <IconButton label="Close panel" icon={<svg />} />
      </>,
    );
    expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'External' }).getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByRole('button', { name: 'Close panel' })).toBeTruthy();
  });

  it('SkipLink moves focus to the main landmark', async () => {
    const user = userEvent.setup();
    Element.prototype.scrollIntoView = vi.fn();
    render(
      <>
        <SkipLink />
        <main id="main">Content</main>
      </>,
    );
    await user.click(screen.getByRole('link', { name: 'Skip to main content' }));
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});

describe('<Tooltip>', () => {
  it('shows on focus, describes the trigger and hides on Escape without closing the dialog', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Results">
        <Tooltip content="Measured at the deepest point of each rep.">
          <button type="button">Knee angle</button>
        </Tooltip>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: 'Knee angle' });
    const describedBy = trigger.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('Measured at the deepest point of each rep.');

    act(() => trigger.focus());
    expect(document.querySelector('.mg-tooltip')).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(document.querySelector('.mg-tooltip')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('toasts', () => {
  function Trigger() {
    const toast = useToast();
    return (
      <button type="button" onClick={() => toast.show({ tone: 'success', title: 'Assessment saved', body: 'Your results are ready.' })}>
        Save
      </button>
    );
  }

  it('announces toasts in a polite live region and can be dismissed', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const live = document.querySelector('.mg-toast-viewport [aria-live="polite"]') as HTMLElement;
    await waitFor(() => expect(live.textContent).toBe('Success: Assessment saved. Your results are ready.'));
    expect(screen.getByRole('listitem').textContent).toContain('Assessment saved');
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('useToast outside the provider fails loudly', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Trigger />)).toThrow('useToast must be used inside <ToastProvider>.');
    consoleError.mockRestore();
  });
});
