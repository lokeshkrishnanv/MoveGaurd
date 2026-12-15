/**
 * Left/right comparison bar with L/R labels, side colours (--mg-left / --mg-right), a centre line and the
 * difference in words. Two modes:
 *  - distribution: shares of a whole (e.g. 46% L / 54% R), drawn as a split bar;
 *  - values: two measurements in a unit (e.g. knee-in 12° L / 4° R), drawn as bars growing from the centre.
 */
import './charts.css';
import { cx } from './internal/cx';
import { formatNumber } from './internal/format';

export type SymmetryKind = 'distribution' | 'values';

export interface SymmetryBarProps {
  /** Visible title (with `showLabel`) and accessible name, e.g. "Landing load distribution" */
  label: string;
  left: number | null | undefined;
  right: number | null | undefined;
  kind?: SymmetryKind;
  /** Values mode: formats a measurement incl. unit, e.g. (v) => `${v.toFixed(1)}°` */
  formatValue?: (value: number) => string;
  leftLabel?: string;
  rightLabel?: string;
  showLabel?: boolean;
  description?: string;
  className?: string;
}

export interface SymmetryModel {
  status: 'ok' | 'partial' | 'no_data';
  leftText: string;
  rightText: string;
  /** bar extents in percent of the full bar width */
  leftExtent: number;
  rightExtent: number;
  differenceText: string;
  summary: string;
}

export function buildSymmetry(
  left: number | null | undefined,
  right: number | null | undefined,
  kind: SymmetryKind,
  formatValue: (value: number) => string,
  labels: { title: string; left: string; right: string },
): SymmetryModel {
  const l = typeof left === 'number' && Number.isFinite(left) ? left : null;
  const r = typeof right === 'number' && Number.isFinite(right) ? right : null;
  const leftWord = labels.left;
  const rightWord = labels.right;

  if (kind === 'distribution') {
    if (l === null || r === null || l < 0 || r < 0 || l + r <= 0) {
      return {
        status: 'no_data',
        leftText: 'No data',
        rightText: 'No data',
        leftExtent: 0,
        rightExtent: 0,
        differenceText: 'No data',
        summary: `${labels.title}: no data.`,
      };
    }
    const leftShare = Math.round((l / (l + r)) * 100);
    const rightShare = 100 - leftShare;
    const diff = Math.abs(leftShare - rightShare);
    const side = leftShare > rightShare ? leftWord.toLowerCase() : rightWord.toLowerCase();
    const differenceText = diff === 0 ? 'Even split' : `${diff} pts more on the ${side}`;
    const spoken = diff === 0 ? 'Even split.' : `${diff} percentage points more on the ${side}.`;
    return {
      status: 'ok',
      leftText: `${leftShare}%`,
      rightText: `${rightShare}%`,
      leftExtent: leftShare,
      rightExtent: rightShare,
      differenceText,
      summary: `${labels.title}: ${leftWord} ${leftShare}%, ${rightWord.toLowerCase()} ${rightShare}%. ${spoken}`,
    };
  }

  if (l === null && r === null) {
    return {
      status: 'no_data',
      leftText: 'No data',
      rightText: 'No data',
      leftExtent: 0,
      rightExtent: 0,
      differenceText: 'No data',
      summary: `${labels.title}: no data.`,
    };
  }
  const maxMagnitude = Math.max(Math.abs(l ?? 0), Math.abs(r ?? 0));
  const extent = (v: number | null) => (v === null || maxMagnitude === 0 ? 0 : (Math.abs(v) / maxMagnitude) * 50);
  const leftText = l === null ? 'No data' : formatValue(l);
  const rightText = r === null ? 'No data' : formatValue(r);
  if (l === null || r === null) {
    const missing = l === null ? leftWord : rightWord;
    return {
      status: 'partial',
      leftText,
      rightText,
      leftExtent: extent(l),
      rightExtent: extent(r),
      differenceText: `Not comparable, no data for the ${missing.toLowerCase()} side`,
      summary: `${labels.title}: ${leftWord} ${leftText}, ${rightWord.toLowerCase()} ${rightText}. Not comparable.`,
    };
  }
  const diff = Math.abs(l - r);
  const diffText = formatValue(diff);
  const equal = diff === 0 || /^[^1-9]*$/.test(diffText);
  const higher = l > r ? leftWord.toLowerCase() : rightWord.toLowerCase();
  const differenceText = equal ? 'No difference' : `${diffText} higher on the ${higher}`;
  return {
    status: 'ok',
    leftText,
    rightText,
    leftExtent: extent(l),
    rightExtent: extent(r),
    differenceText,
    summary: `${labels.title}: ${leftWord} ${leftText}, ${rightWord.toLowerCase()} ${rightText}. ${differenceText}.`,
  };
}

export function SymmetryBar({
  label,
  left,
  right,
  kind = 'distribution',
  formatValue = (v) => formatNumber(v, 1),
  leftLabel = 'Left',
  rightLabel = 'Right',
  showLabel = true,
  description,
  className,
}: SymmetryBarProps) {
  const model = buildSymmetry(left, right, kind, formatValue, { title: label, left: leftLabel, right: rightLabel });
  return (
    <figure className={cx('mg-viz mg-viz-symmetry', `mg-viz-symmetry--${kind}`, `is-${model.status}`, className)}>
      {showLabel && <figcaption className="mg-viz-title mg-viz-symmetry__title">{label}</figcaption>}
      <div className="mg-viz-symmetry__body" role="img" aria-label={description ? `${model.summary} ${description}` : model.summary}>
        <div className="mg-viz-symmetry__values">
          <span className="mg-viz-symmetry__side">
            <span className="mg-viz-side-tag mg-viz-side-tag--left">L</span>
            <span className="mg-viz-symmetry__word">{leftLabel}</span>
            <span className={cx('mg-viz-symmetry__number', model.leftText === 'No data' && 'is-missing')}>{model.leftText}</span>
          </span>
          <span className="mg-viz-symmetry__side mg-viz-symmetry__side--right">
            <span className={cx('mg-viz-symmetry__number', model.rightText === 'No data' && 'is-missing')}>{model.rightText}</span>
            <span className="mg-viz-symmetry__word">{rightLabel}</span>
            <span className="mg-viz-side-tag mg-viz-side-tag--right">R</span>
          </span>
        </div>
        <div className="mg-viz-symmetry__bar">
          {model.leftExtent > 0 && (
            <span className="mg-viz-symmetry__fill mg-viz-symmetry__fill--left" style={{ width: `${model.leftExtent}%` }} />
          )}
          {model.rightExtent > 0 && (
            <span className="mg-viz-symmetry__fill mg-viz-symmetry__fill--right" style={{ width: `${model.rightExtent}%` }} />
          )}
          <span className="mg-viz-symmetry__centre" />
        </div>
        <p className="mg-viz-symmetry__diff">{model.differenceText}</p>
        {description && <p className="mg-viz-desc">{description}</p>}
      </div>
    </figure>
  );
}
