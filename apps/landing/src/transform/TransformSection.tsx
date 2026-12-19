/**
 * Second signature experience (brief Part 4): a scroll-driven 3D transformation from a smartphone
 * camera to the MoveGuard pipeline and product. A tall section pins a canvas with CSS sticky; anime.js
 * onScroll maps native scrolling to progress p, and the scene is the pure function sceneAt(p).
 * Reduced motion: no pinning, four stage blocks with still renders of each stage.
 */
import { Suspense, lazy, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { animate, createScope, onScroll, utils } from 'animejs';
import { ErrorBoundary, useTheme } from '@moveguard/ui';
import { CANVAS_DESCRIPTION, EXAMPLE_CAPTION, EXAMPLE_NOTE, LABELS, PIPELINE_STEPS, SECTION_EYEBROW, SECTION_TITLE, STAGE_COPY, type LabelId } from './content';
import { STAGES, pipelineCount, pipelineOpacityAt, stageAt } from './scene/stages';
import { detectQuality, useInView, useMediaQuery, useReducedMotion } from './hooks';
import { LINK_COUNT_STATIC } from './linkCount';
import './transform.css';

const TransformCanvas = lazy(() => import('./three/TransformCanvas'));

const LABEL_IDS = Object.keys(LABELS) as LabelId[];

export default function TransformSection() {
  const reduce = useReducedMotion();
  return reduce ? <StaticStages /> : <PinnedStages />;
}

// ───────────────────────── shared pieces ─────────────────────────

function SectionHeading({ visible }: { visible: boolean }) {
  return (
    <h2 id="tf-title" className={visible ? 'tf__title' : 'tf__kicker'}>
      {visible ? SECTION_TITLE : SECTION_EYEBROW}
      {visible ? null : <span className="mg-visually-hidden">: {SECTION_TITLE.toLowerCase()}</span>}
    </h2>
  );
}

function Pipeline({ listRef, allActive = false }: { listRef?: RefObject<HTMLOListElement | null>; allActive?: boolean }) {
  return (
    <ol ref={listRef} className={allActive ? 'tf-pipeline tf-pipeline--static' : 'tf-pipeline'} aria-label="Processing pipeline">
      {PIPELINE_STEPS.map((step, i) => (
        <li key={step} className="tf-pipeline__step" data-step={i} data-active={allActive ? '' : undefined}>
          {step}
        </li>
      ))}
    </ol>
  );
}

/** DOM label layer positioned over the canvas by the frame driver (decorative, hidden from AT). */
function LabelLayer({ layerRef, compact }: { layerRef: RefObject<HTMLDivElement | null>; compact: boolean }) {
  return (
    <div ref={layerRef} className="tf-overlay" aria-hidden="true">
      <svg className="tf-overlay__svg" focusable="false">
        {LABEL_IDS.map((id) => (
          <g key={id} data-connector={id} style={{ opacity: 0 }}>
            <path className="tf-overlay__line" />
            <circle className="tf-overlay__dot" r={2.5} />
          </g>
        ))}
        {Array.from({ length: LINK_COUNT_STATIC }, (_, i) => (
          <g key={`link${i}`} data-link={i} style={{ opacity: 0 }}>
            <path className="tf-overlay__link" />
            <circle className="tf-overlay__dot" r={2.5} />
            <circle className="tf-overlay__dot" r={2.5} />
          </g>
        ))}
      </svg>
      {LABEL_IDS.map((id) => {
        const l = LABELS[id];
        const knee = id === 'kneeL' || id === 'kneeR';
        const measures = id === 'measures';
        return (
          <div key={id} className="tf-label" data-label={id} data-side="right" style={{ opacity: 0 }}>
            <div className="tf-label__box">
              <span className="tf-label__title">
                {compact ? l.short : l.text}
                {knee ? (
                  <>
                    {' '}
                    <span data-knee-value={id === 'kneeL' ? 'left' : 'right'} />
                  </>
                ) : null}
                {measures && !compact ? (
                  <>
                    {' '}
                    <span data-knee-values="" />
                  </>
                ) : null}
              </span>
              {/* Narrow screens: the measurement chip stacks its values so it fits beside the phone. */}
              {measures && compact ? (
                <span className="tf-label__title">
                  <span data-knee-values="" />
                </span>
              ) : null}
              {knee ? <span className="tf-label__detail">{id === 'kneeR' ? 'Inward drift · example' : 'Example value'}</span> : null}
              {/* The measurement chip always says it is an example. */}
              {measures ? <span className="tf-label__detail">{compact ? EXAMPLE_NOTE : l.detail}</span> : null}
              {!knee && !measures && l.detail && !compact ? <span className="tf-label__detail">{l.detail}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** First stage whose scene shows example numbers (knee angles, risk, plan, trend, passport). */
const EXAMPLE_STAGE = 2;

/** Visible caption over the 3D view: the values on screen are examples, not a live analysis. */
function ExampleNote({ visible }: { visible?: boolean }) {
  return (
    <p className="tf__example-note" data-example-note data-visible={visible ? '' : undefined}>
      {EXAMPLE_CAPTION}
    </p>
  );
}

function CanvasFallback() {
  return <p className="tf__fallback">The 3D illustration could not start on this device. Each step is described in the text.</p>;
}

// ───────────────────────── pinned, scroll-driven ─────────────────────────

function PinnedStages() {
  const { theme } = useTheme();
  const sectionRef = useRef<HTMLElement>(null);
  const pipelineRef = useRef<HTMLOListElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const progress = useRef({ p: 0 });
  const invalidateRef = useRef<(() => void) | null>(null);
  const near = useInView(sectionRef, '900px');
  const onScreen = useInView(sectionRef, '80px');
  const compact = useMediaQuery('(max-width: 820px)');
  const [quality] = useState(detectQuality);
  const [mounted, setMounted] = useState(false);
  if (near && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const stages = Array.from(section.querySelectorAll<HTMLElement>('[data-stage]'));
    const ticks = Array.from(section.querySelectorAll<HTMLElement>('[data-tick]'));
    const note = section.querySelector<HTMLElement>('[data-example-note]');
    const steps = Array.from(section.querySelectorAll<HTMLElement>('[data-step]'));
    let lastStage = -1;
    let lastSteps = -1;
    let lastPipe = -1;

    const showStage = (next: number) => {
      const prev = lastStage;
      lastStage = next;
      stages.forEach((el, i) => el.toggleAttribute('data-active', i === next));
      ticks.forEach((el, i) => el.toggleAttribute('data-active', i === next));
      note?.toggleAttribute('data-visible', next >= EXAMPLE_STAGE);
      if (prev < 0) {
        stages.forEach((el, i) => utils.set(el, { opacity: i === next ? 1 : 0, y: 0 }));
        return;
      }
      const dir = next > prev ? 1 : -1;
      animate(stages[prev]!, { opacity: 0, y: -14 * dir, duration: 240, ease: 'out(2)' });
      animate(stages[next]!, { opacity: [0, 1], y: [18 * dir, 0], duration: 560, delay: 90, ease: 'out(3)' });
    };

    const sync = () => {
      const p = progress.current.p;
      const st = stageAt(p);
      if (st !== lastStage) showStage(st);
      const n = pipelineCount(p);
      if (n !== lastSteps) {
        lastSteps = n;
        steps.forEach((el, i) => {
          el.toggleAttribute('data-active', i < n);
          el.toggleAttribute('data-current', i === n - 1);
        });
      }
      const po = Math.round(pipelineOpacityAt(p) * 100) / 100;
      if (po !== lastPipe && pipelineRef.current) {
        lastPipe = po;
        pipelineRef.current.style.opacity = String(po);
      }
      invalidateRef.current?.();
    };

    const scope = createScope({ root: sectionRef });
    scope.add(() => {
      animate(progress.current, {
        p: [0, 1],
        ease: 'linear',
        duration: 1000,
        autoplay: onScroll({ target: section, enter: 'top top', leave: 'bottom bottom', sync: 0.9 }),
        onUpdate: sync,
      });
    });
    sync();
    return () => scope.revert();
  }, []);

  return (
    <section ref={sectionRef} id="movement-analysis" className="tf tf--pinned" aria-labelledby="tf-title">
      <div className="tf__sticky">
        <div className="tf__copy">
          <SectionHeading visible={false} />
          <div className="tf__stages">
            {STAGE_COPY.map((s) => (
              <article key={s.index} className="tf__stage" data-stage={s.index} data-active={s.index === 0 ? '' : undefined}>
                <p className="tf__eyebrow">{s.eyebrow}</p>
                <h3 className="tf__heading">{s.heading}</h3>
                <p className="tf__body">{s.body}</p>
              </article>
            ))}
          </div>
          <div className="tf__ticks" aria-hidden="true">
            {STAGES.map((s) => (
              <span key={s.index} className="tf__tick" data-tick={s.index} data-active={s.index === 0 ? '' : undefined}>
                {String(s.index + 1).padStart(2, '0')}
              </span>
            ))}
          </div>
        </div>
        <div className="tf__visual">
          <div className="tf__canvas">
            {mounted ? (
              <ErrorBoundary fallback={() => <CanvasFallback />}>
                <Suspense fallback={null}>
                  <TransformCanvas
                    progress={progress}
                    active={onScreen}
                    quality={quality}
                    theme={theme}
                    overlay={overlayRef}
                    invalidateRef={invalidateRef}
                    animateLoops
                  />
                </Suspense>
              </ErrorBoundary>
            ) : null}
            <LabelLayer layerRef={overlayRef} compact={compact} />
            <ExampleNote />
          </div>
          <p className="mg-visually-hidden">{CANVAS_DESCRIPTION}</p>
          <Pipeline listRef={pipelineRef} />
        </div>
      </div>
    </section>
  );
}

// ───────────────────────── reduced motion: four still stages ─────────────────────────

function StillView({ p, compact, exampleNote }: { p: number; compact: boolean; exampleNote: boolean }) {
  const { theme } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const near = useInView(ref, '400px');
  const [quality] = useState(detectQuality);
  return (
    <div ref={ref} className="tf__still">
      {near ? (
        <ErrorBoundary fallback={() => <CanvasFallback />}>
          <Suspense fallback={null}>
            <TransformCanvas fixedP={p} active quality={quality} theme={theme} overlay={overlayRef} animateLoops={false} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      <LabelLayer layerRef={overlayRef} compact={compact} />
      {exampleNote ? <ExampleNote visible /> : null}
    </div>
  );
}

function StaticStages() {
  const compact = useMediaQuery('(max-width: 820px)');
  return (
    <section id="movement-analysis" className="tf tf--static" aria-labelledby="tf-title">
      <div className="tf__static-head">
        <p className="tf__kicker" aria-hidden="true">
          {SECTION_EYEBROW}
        </p>
        <SectionHeading visible />
        <p className="mg-visually-hidden">{CANVAS_DESCRIPTION}</p>
      </div>
      <ol className="tf__static-list">
        {STAGE_COPY.map((s) => (
          <li key={s.index} className="tf__static-stage">
            <div className="tf__static-copy">
              <p className="tf__eyebrow">{s.eyebrow}</p>
              <h3 className="tf__heading">{s.heading}</h3>
              <p className="tf__body">{s.body}</p>
              {s.index === 2 ? <Pipeline allActive /> : null}
            </div>
            <StillView p={STAGES[s.index]!.keyP} compact={compact} exampleNote={s.index >= EXAMPLE_STAGE} />
          </li>
        ))}
      </ol>
    </section>
  );
}
