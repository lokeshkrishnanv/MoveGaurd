/**
 * One complete hero layer. Rendered twice in identical positions: State A (anatomy, interactive and
 * accessible) and State B (analysis, an aria-hidden inert visual duplicate whose clip-path is the wipe).
 * Only the statement and the figure label differ between the layers; colours come from the layer's tokens.
 */
import type { MouseEvent } from 'react';
import { Button } from '@moveguard/ui';
import { appLink } from '../config';
import { scrollToId } from '../lib/scroll';
import type { VariationId } from '../models';
import { HERO_COPY, STATEMENTS, figureLabel, illustrationDescription, type HeroLayer } from './copy';
import { getVariation, HERO_VARIATIONS } from './variations';
import { PANEL_ID, TAB_ID, VariationSelector } from './VariationSelector';

export const TITLE_ID = 'mg-hero-title';
const PUSH_HINT_ID = 'mg-hero-push-hint';
const LOADING_ID = 'mg-hero-loading';

export interface HeroContentProps {
  layer: HeroLayer;
  /** Variation chosen in the selector (tab state). */
  selected: VariationId;
  /** Variation whose model and caption are currently shown (lags `selected` during a transition). */
  shown: VariationId;
  /** Text alternative of the shown object. */
  objectLabel: string;
  analysisOn: boolean;
  /** The 3D object is available (hides the push control in the honest no-WebGL state). */
  objectAvailable: boolean;
  /** The 3D object is drawn and can be pushed (false while the scene or its meshes load). */
  objectLive: boolean;
  onSelect?: (id: VariationId) => void;
  onPush?: () => void;
  onNudge?: (direction: -1 | 1) => void;
  onToggleAnalysis?: () => void;
}

export function HeroContent(props: HeroContentProps) {
  const { layer, selected, shown, objectLabel, analysisOn, objectAvailable, objectLive } = props;
  const a = layer === 'a';
  const loading = objectAvailable && !objectLive;
  const statement = STATEMENTS[layer];
  const variation = getVariation(shown);
  const fig = figureLabel(variation);

  const openApp = (e: MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.href = appLink('/');
  };
  const seeHow = (e: MouseEvent<HTMLAnchorElement>) => {
    if (scrollToId(HERO_COPY.explainerId, { focus: true })) e.preventDefault();
  };

  return (
    <div className="mg-hero__inner">
      <div className="mg-hero__copy">
        <div className="mg-hero__intro" data-hero-measure={a ? 'sweep' : undefined}>
          <p className="mg-hero__eyebrow mg-eyebrow" data-hero-intro="eyebrow">
            <span className="mg-hero__rule" aria-hidden="true" data-hero-intro="rule" />
            {HERO_COPY.eyebrow}
          </p>
          <h1 className="mg-hero__title" id={a ? TITLE_ID : undefined} data-hero-title>
            {HERO_COPY.title}
          </h1>
        </div>
        <div className="mg-hero__lead" data-hero-intro="lead" data-hero-measure={a ? 'lead' : undefined}>
          <p className="mg-hero__lead-text">{HERO_COPY.lead}</p>
          <div className="mg-hero__ctas">
            <Button
              href={appLink('/')}
              variant="primary"
              size="lg"
              data-mirror="cta-primary"
              tabIndex={a ? undefined : -1}
              onClick={a ? openApp : undefined}
            >
              {HERO_COPY.primaryCta}
            </Button>
            <Button
              href={`#${HERO_COPY.explainerId}`}
              variant="secondary"
              size="lg"
              data-mirror="cta-secondary"
              tabIndex={a ? undefined : -1}
              onClick={a ? seeHow : undefined}
            >
              {HERO_COPY.secondaryCta}
            </Button>
          </div>
        </div>
        <div className="mg-hero__statement" data-hero-intro="statement" data-hero-measure={a ? 'statement' : undefined}>
          <p className="mg-hero__statement-label mg-eyebrow">{statement.label}</p>
          <p className="mg-hero__statement-headline">{statement.headline}</p>
          <p className="mg-hero__statement-text">{statement.text}</p>
          {a ? (
            // State B is a visual-only twin (aria-hidden): its statement is read here, after State A's.
            <div className="mg-visually-hidden">
              <p>{STATEMENTS.b.label}</p>
              <p>{STATEMENTS.b.headline}</p>
              <p>{STATEMENTS.b.text}</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mg-hero__aside">
        {/* Without an object (no WebGL) the label has nothing to name: hidden, but kept for the layout. */}
        <p
          className="mg-hero__figure"
          data-hero-intro="aside"
          data-hero-measure={a ? 'figure' : undefined}
          data-object-unavailable={objectAvailable ? undefined : ''}
        >
          <span className="mg-hero__figure-index">{fig.index}</span>
          <span className="mg-hero__figure-kind">{fig.kind}</span>
          <span className="mg-hero__figure-note">{fig.note}</span>
        </p>
        <div className="mg-hero__stage" aria-hidden="true" data-hero-measure={a ? 'stage' : undefined}>
          {loading ? <span className="mg-hero__loading">{HERO_COPY.loadingLabel}</span> : null}
        </div>
        <div className="mg-hero__variation" data-hero-intro="aside" data-hero-measure={a ? 'variation' : undefined}>
          <VariationSelector selected={selected} interactive={a} onSelect={props.onSelect} />
          <div
            className="mg-hero__caption"
            role={a ? 'tabpanel' : undefined}
            id={a ? PANEL_ID : undefined}
            aria-labelledby={a ? TAB_ID(selected) : undefined}
            tabIndex={a ? 0 : undefined}
            data-hero-caption
          >
            {/* Every caption sits in the same grid cell, only the shown one visible: the block is as tall as
                the longest caption at this width, so the selector above never jumps between variations. */}
            <div className="mg-hero__caption-stack">
              {HERO_VARIATIONS.map((v) => {
                const current = v.id === variation.id;
                return (
                  <div key={v.id} className="mg-hero__caption-item" data-current={current ? '' : undefined} aria-hidden={current ? undefined : true}>
                    <p className="mg-hero__caption-name mg-eyebrow">
                      <span className="mg-hero__caption-index">{v.index}</span> {v.name}
                    </p>
                    <p className="mg-hero__caption-headline">{v.headline}</p>
                    <p className="mg-hero__caption-text">{v.text}</p>
                  </div>
                );
              })}
            </div>
            {a && objectAvailable ? <p className="mg-visually-hidden">{illustrationDescription(objectLabel)}</p> : null}
          </div>
          <div className="mg-hero__controls">
            {objectAvailable ? (
              <button
                type="button"
                className="mg-hero__control"
                data-mirror="push"
                tabIndex={a ? undefined : -1}
                aria-disabled={objectLive ? undefined : true}
                aria-describedby={a ? (objectLive ? PUSH_HINT_ID : `${PUSH_HINT_ID} ${LOADING_ID}`) : undefined}
                onClick={a && objectLive ? props.onPush : undefined}
                onKeyDown={
                  a
                    ? (e) => {
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          if (objectLive) props.onNudge?.(e.key === 'ArrowLeft' ? -1 : 1);
                        }
                      }
                    : undefined
                }
              >
                <svg className="mg-hero__control-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M12 3v9" />
                  <circle cx="12" cy="16" r="4" />
                  <path d="M3 16h3M18 16h3" />
                </svg>
                {HERO_COPY.pushLabel}
              </button>
            ) : null}
            <button
              type="button"
              className="mg-hero__control mg-hero__control--toggle"
              data-mirror="analysis"
              aria-pressed={analysisOn}
              tabIndex={a ? undefined : -1}
              onClick={a ? props.onToggleAnalysis : undefined}
            >
              <span className="mg-hero__toggle-mark" aria-hidden="true" />
              {HERO_COPY.analysisToggle}
            </button>
            {a && objectAvailable ? (
              <span id={PUSH_HINT_ID} className="mg-visually-hidden">
                {HERO_COPY.pushHint}
              </span>
            ) : null}
            {a && loading ? (
              <span id={LOADING_ID} className="mg-visually-hidden">
                {HERO_COPY.loadingHint}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
