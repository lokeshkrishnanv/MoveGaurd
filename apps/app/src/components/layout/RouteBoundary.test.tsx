/**
 * Error fallbacks (p16-copy-button, p16-offline): both the route boundary and the root fallback offer "Copy error
 * details" (the message only), and a page that cannot load while offline says so instead of blaming an update.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppErrorFallback } from '../../App';
import { RouteBoundary, errorDetailsText, isChunkLoadError } from './RouteBoundary';

const writeText = vi.fn(async (_text: string) => undefined);

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

function Boom({ error }: { error: Error }): never {
  throw error;
}

function renderFailingPage(error: Error) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // React logs caught render errors
  render(
    <MemoryRouter>
      <RouteBoundary>
        <Boom error={error} />
      </RouteBoundary>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true });
  setOnline(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setOnline(true);
});

const CHUNK = new TypeError('Failed to fetch dynamically imported module: https://moveguard-app.vercel.app/assets/ProgressPage-abc123.js');

describe('route error fallback', () => {
  it('copies only the error message', async () => {
    renderFailingPage(new Error('Cannot read properties of undefined (reading "items")'));
    expect(screen.getByRole('heading', { name: 'This page stopped working' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy error details' }));
    });
    expect(writeText).toHaveBeenCalledWith('Cannot read properties of undefined (reading "items")');
  });

  it('says a page cannot open while offline, then that it can be reloaded once back online', async () => {
    setOnline(false);
    renderFailingPage(CHUNK);
    expect(screen.getByRole('heading', { name: 'You are offline' })).toBeTruthy();
    expect(screen.getByText(/has not been downloaded to this device yet/)).toBeTruthy();
    expect(screen.queryByText(/may have been updated/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy error details' })).toBeTruthy();

    setOnline(true);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'You are back online' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Reload the app' })).toBeTruthy();
  });

  it('suggests an update or a dropped connection when online', () => {
    renderFailingPage(CHUNK);
    expect(screen.getByRole('heading', { name: 'This page needs a refresh' })).toBeTruthy();
    expect(screen.getByText(/It may have been updated, or the connection dropped/)).toBeTruthy();
  });

  it('recognises chunk errors and limits the copied text', () => {
    expect(isChunkLoadError(CHUNK)).toBe(true);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
    expect(errorDetailsText(new Error('x'.repeat(600)))).toHaveLength(501);
    expect(errorDetailsText(new Error('  '))).toBe('Unknown error');
  });
});

describe('root error fallback', () => {
  it('offers "Copy error details" next to reload and retry', async () => {
    const reset = vi.fn();
    render(<AppErrorFallback error={new Error('Repository failed to start')} reset={reset} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy error details' }));
    });
    expect(writeText).toHaveBeenCalledWith('Repository failed to start');
    fireEvent.click(screen.getByRole('button', { name: 'Try again without reloading' }));
    expect(reset).toHaveBeenCalled();
  });
});
