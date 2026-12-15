/**
 * 0–100 score dial with the category shape and label, plus the score source caption
 * ("Development heuristic (not validated)" / "Trained model vX"). Not-scored states render a dashed ring
 * and no number.
 */
import type { CSSProperties } from 'react';
import { useId } from 'react';
import type { RiskCategory, RiskSource } from '@moveguard/core';
import './charts.css';
import { cx } from './internal/cx';
import { riskSourceLabel, type ScoreStatus } from './internal/risk';
import { SvgShape } from './internal/shapes';
import { clampScore, resolveBadgeState } from './RiskBadge';

export interface ScoreDialProps {
  /** Default 'scored'. A 'scored' dial without a valid score and category is shown as unavailable. */
  status?: ScoreStatus;
  score?: number | null;
  category?: RiskCategory | null;
  /** Score source; renders the caption "Trained model vX" or "Development heuristic (not validated)" */
  source?: RiskSource | null;
  modelVersion?: string | null;
  /** Caption override (takes precedence over `source`) */
  sourceLabel?: string;
  /** Accessible name prefix (default "Movement risk score") */
  title?: string;
  /** Rendered diameter in px (default 200) */
  size?: number;
  description?: string;
  className?: string;
}

const C = 100;
const R = 76;
const START = -120;
const SWEEP = 240;

export function ScoreDial({
  status = 'scored',
  score,
  category,
  source,
  modelVersion,
  sourceLabel,
  title = 'Movement risk score',
  size = 200,
  description,
  className,
}: ScoreDialProps) {
  const descId = `${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-desc`;
  const validScore = typeof score === 'number' && Number.isFinite(score);
  const state = resolveBadgeState(category, status === 'scored' && !validScore ? 'unavailable' : status);
  const scored = state.kind === 'scored';
  const value = scored ? Math.round(clampScore(score as number)) : null;
  const caption = sourceLabel ?? (source ? riskSourceLabel(source, modelVersion) : undefined);
  const tone = scored ? state.category : 'none';

  const ariaLabel = scored
    ? `${title}: ${value} out of 100, ${state.label}.`
    : `${title}: not scored. ${state.label}.`;

  return (
    <figure
      className={cx('mg-viz mg-viz-dial', `mg-viz-dial--${tone}`, !scored && 'mg-viz-dial--not-scored', className)}
      style={{ '--mg-viz-dial-size': `${size}px` } as CSSProperties}
      data-status={scored ? 'scored' : state.status}
    >
      <div
        className="mg-viz-dial__face"
        role="img"
        aria-label={ariaLabel}
        aria-describedby={description ? descId : undefined}
      >
        <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
          {scored ? (
            <>
              <path d={arcPath(R, START, START + SWEEP)} className="mg-viz-dial__track" />
              <DialTicks />
              {value !== null && value > 0 && (
                <path
                  d={arcPath(R, START, START + (SWEEP * value) / 100)}
                  className={`mg-viz-dial__value-arc mg-viz-stroke--${state.category}`}
                  pathLength={1}
                />
              )}
              <Pointer value={value ?? 0} />
              <text x={polar(R, START)[0]} y={164} textAnchor="middle" className="mg-viz-dial__end">
                0
              </text>
              <text x={polar(R, START + SWEEP)[0]} y={164} textAnchor="middle" className="mg-viz-dial__end">
                100
              </text>
            </>
          ) : (
            <path d={arcPath(R, START, START + SWEEP)} className="mg-viz-dial__track-dashed" />
          )}
        </svg>
        <div className="mg-viz-dial__center" aria-hidden="true">
          {scored ? (
            <>
              <span className="mg-viz-dial__value">{value}</span>
              <span className="mg-viz-dial__max">of 100</span>
            </>
          ) : (
            <svg className="mg-viz-dial__ring" viewBox="0 0 24 24" focusable="false">
              <SvgShape shape="ring" cx={12} cy={12} r={8} className="mg-viz-shape mg-viz-shape--none" />
            </svg>
          )}
          <span className={cx('mg-viz-dial__category', `mg-viz-ink--${tone}`)}>
            {scored && (
              <svg className="mg-viz-dial__glyph" viewBox="0 0 16 16" focusable="false">
                <SvgShape shape={state.shape} cx={8} cy={8} r={4.8} className={`mg-viz-shape mg-viz-shape--${state.category}`} />
              </svg>
            )}
            {state.label}
          </span>
        </div>
      </div>
      {(caption || description) && (
        <figcaption className="mg-viz-dial__caption">
          {caption && <span className="mg-viz-dial__source">{caption}</span>}
          {description && (
            <span className="mg-viz-dial__desc" id={descId}>
              {description}
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

function DialTicks() {
  const ticks = [];
  for (let i = 0; i <= 10; i++) {
    const angle = START + (SWEEP * i) / 10;
    const major = i % 5 === 0;
    const [x1, y1] = polar(R + 10, angle);
    const [x2, y2] = polar(R + (major ? 17 : 13.5), angle);
    ticks.push(
      <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={major ? 'mg-viz-dial__tick is-major' : 'mg-viz-dial__tick'} />,
    );
  }
  return <g>{ticks}</g>;
}

function Pointer({ value }: { value: number }) {
  const angle = START + (SWEEP * value) / 100;
  const [x1, y1] = polar(R - 9, angle);
  const [x2, y2] = polar(R + 9, angle);
  return <line x1={x1} y1={y1} x2={x2} y2={y2} className="mg-viz-dial__pointer" />;
}

/** Point on the dial circle; angle in degrees clockwise from 12 o'clock. */
function polar(radius: number, angleDeg: number): [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  return [round(C + radius * Math.sin(a)), round(C - radius * Math.cos(a))];
}

function arcPath(radius: number, fromDeg: number, toDeg: number): string {
  const [x0, y0] = polar(radius, fromDeg);
  const [x1, y1] = polar(radius, toDeg);
  const large = toDeg - fromDeg > 180 ? 1 : 0;
  return `M${x0} ${y0} A${radius} ${radius} 0 ${large} 1 ${x1} ${y1}`;
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
