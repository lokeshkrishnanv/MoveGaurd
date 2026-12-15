/**
 * Catches render errors below it and shows a calm fallback: what happened, a retry, and "Copy error details", which
 * copies only the error message (never component state, props, stack traces or anything the person entered).
 * Resets on retry or when one of `resetKeys` changes (pass the route path so navigating away recovers).
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { CopyButton } from './CopyButton';
import { ErrorState } from './ErrorState';

export interface ErrorBoundaryFallbackProps {
  error: Error;
  /** Clears the error and renders the children again. */
  reset: () => void;
}

export interface ErrorBoundaryProps {
  children?: ReactNode;
  /** Custom fallback (replaces the default ErrorState). */
  fallback?: (props: ErrorBoundaryFallbackProps) => ReactNode;
  /** Default fallback title. */
  title?: ReactNode;
  /** Default fallback guidance. */
  body?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  /** Report the error (e.g. to your own logging). Do not attach personal data. */
  onError?: (error: Error, info: ErrorInfo) => void;
  /** Called before the boundary resets (retry or a reset key change). */
  onReset?: () => void;
  /** The boundary resets when any of these values change. */
  resetKeys?: readonly unknown[];
  className?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

const MAX_DETAIL_LENGTH = 500;

/** Normalises anything thrown into an Error. */
export function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (typeof value === 'string') return new Error(value);
  return new Error('Unknown error');
}

/** The text "Copy error details" copies: the error message only, trimmed and length-limited. */
export function errorDetailsText(error: Error): string {
  const message = (error.message || 'Unknown error').trim();
  return message.length > MAX_DETAIL_LENGTH ? `${message.slice(0, MAX_DETAIL_LENGTH)}…` : message;
}

function keysChanged(prev: readonly unknown[] = [], next: readonly unknown[] = []): boolean {
  return prev.length !== next.length || prev.some((value, i) => !Object.is(value, next[i]));
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: toError(error) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onError?.(toError(error), info);
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && keysChanged(prevProps.resetKeys, this.props.resetKeys)) this.reset();
  }

  reset = (): void => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback({ error, reset: this.reset });
    const details = errorDetailsText(error);
    return (
      <ErrorState
        className={this.props.className}
        title={this.props.title ?? 'This part of MoveGuard stopped working'}
        body={this.props.body ?? <p>Try again. If it keeps happening, reload the page.</p>}
        headingLevel={this.props.headingLevel}
        onRetry={this.reset}
        secondaryAction={<CopyButton text={details} label="Copy error details" size="md" />}
        details={details}
        announce
      />
    );
  }
}
