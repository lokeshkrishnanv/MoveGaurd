/**
 * Assessment progress indicator: complete / current / upcoming steps, `aria-current="step"` on the current one, and
 * each state spoken ("Completed", "Current step", "Not started") and drawn as a shape (check, ring, hollow).
 */
import type { ReactNode } from 'react';
import { CheckIcon } from '../icons/icons';
import { cx } from './internal/cx';
import './progress.css';

export interface StepItem {
  id: string;
  label: ReactNode;
  description?: ReactNode;
}

export type StepState = 'complete' | 'current' | 'upcoming';

export interface StepsProps {
  steps: StepItem[];
  /** Index of the current step (0-based). Use steps.length when everything is complete. */
  current: number;
  /** Accessible name of the list (default "Assessment progress"). */
  label?: string;
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}

const STATE_TEXT: Record<StepState, string> = {
  complete: 'Completed',
  current: 'Current step',
  upcoming: 'Not started',
};

export function stepState(index: number, current: number): StepState {
  if (index < current) return 'complete';
  if (index === current) return 'current';
  return 'upcoming';
}

export function Steps({ steps, current, label = 'Assessment progress', orientation = 'horizontal', className }: StepsProps) {
  const total = steps.length;
  const position = Math.min(Math.max(current, 0), total);
  const currentStep = steps[position];
  return (
    <div className={cx('mg-steps', `mg-steps--${orientation}`, className)}>
      <p className="mg-steps__summary" aria-hidden="true">
        {position >= total ? `All ${total} steps complete` : `Step ${position + 1} of ${total}`}
        {currentStep && <span className="mg-steps__summary-label"> · {currentStep.label}</span>}
      </p>
      <ol className="mg-steps__list" aria-label={label}>
        {steps.map((step, index) => {
          const state = stepState(index, position);
          return (
            <li
              key={step.id}
              className={cx('mg-step', `mg-step--${state}`)}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className="mg-step__marker" aria-hidden="true">
                {state === 'complete' ? <CheckIcon size={14} /> : <span className="mg-step__number">{index + 1}</span>}
              </span>
              <span className="mg-step__text">
                <span className="mg-visually-hidden">{STATE_TEXT[state]}: </span>
                <span className="mg-step__label">{step.label}</span>
                {step.description && <span className="mg-step__description">{step.description}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
