/**
 * The Movement Pendulum hero (MASTER_PROMPT Part 3, landing-hero brief).
 *
 * Two full layers share the hero: State A (anatomy) and State B (analysis). A 3D model hangs from a thin
 * line; the line, extended to the edges of the window, is the boundary between the layers and the split
 * between the model's anatomy and analysis renders. The pendulum is a real simulation (physics/), driven by
 * drag, taps, keyboard pushes, the analysis-view hold and variation switches.
 *
 * Default export, no required props; works standalone.
 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject, type SyntheticEvent } from 'react';
import type { ModelQuality, VariationId } from '../models';
import { createBridge, restWipe, stepAnalysis, writeClip } from './bridge';
import { createObjectDrag, INTERACTIVE } from './drag';
import { HeroContent, TITLE_ID } from './HeroContent';
import { PointerSwing } from './interaction';
import { computeLayout, swingAmplitudes, type HeroLayout, type HeroMode, type LayoutMeasure } from './layout';
import { metaForLabel } from './objectLabel';
import { setAccentVars, useHeroMotion, type MotionCallbacks } from './useHeroMotion';
import { DEFAULT_VARIATION, HERO_VARIATIONS } from './variations';
import type { Rect, Vec2 } from './wipe/geometry';
import './hero.css';

const HeroScene = lazy(() => import('./scene/HeroScene'));

/** Space above the stage reserved for the visible cord in the stacked layout (px). */
const STACKED_WINDOW_TOP = 56;
/** Longest wait for the default object's meshes before the scene mounts anyway (ms). */
const READY_TIMEOUT_MS = 6000;
/** Longest wait for an incoming variation's meshes before the switch runs anyway (ms). */
const SWITCH_WAIT_MS = 1200;

/** Client px to canvas px (the wipe window), or null before the first layout. */
function clientToCanvas(root: HTMLElement, layout: HeroLayout | null, x: number, y: number): Vec2 | null {
  if (!layout) return null;
  const r = root.getBoundingClientRect();
  return { x: x - r.left - layout.window.x, y: y - r.top - layout.window.y };
}

/** Grab cursor on the hero: over the object (hover), holding it (drag) or neither. */
function setGrab(root: HTMLElement, state: '' | 'hover' | 'drag'): void {
  if (state) root.setAttribute('data-grab', state);
  else root.removeAttribute('data-grab');
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    on();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

function useMediaQuery(query: string): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

/** Layout-box position of `el` inside `container` (ignores transforms, so intro animations do not skew it). */
function boxWithin(el: HTMLElement | null, container: HTMLElement): Rect | null {
  if (!el) return null;
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== container) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  if (node !== container) return null;
  return { x, y, width: el.offsetWidth, height: el.offsetHeight };
}

function measure(root: HTMLElement, layerA: HTMLElement): LayoutMeasure | null {
  const q = (name: string) => boxWithin(layerA.querySelector<HTMLElement>(`[data-hero-measure="${name}"]`), layerA);
  const stage = q('stage');
  const intro = q('sweep');
  const statement = q('statement');
  const figure = q('figure');
  if (!stage || !intro || !statement || !figure || stage.width < 10 || stage.height < 10) return null;
  const mode: HeroMode = getComputedStyle(root).getPropertyValue('--hero-mode').trim() === 'wide' ? 'wide' : 'stacked';
  const width = layerA.offsetWidth;
  const height = layerA.offsetHeight;
  let window: Rect;
  if (mode === 'wide') {
    window = { x: 0, y: 0, width, height };
  } else {
    const top = Math.max(0, stage.y - STACKED_WINDOW_TOP);
    const bottom = Math.min(height, Math.max(statement.y + statement.height, figure.y + figure.height) + 28);
    window = { x: 0, y: top, width, height: Math.max(120, bottom - top) };
  }
  return { mode, hero: { width, height }, window, stage, sweep: mode === 'wide' ? intro : statement, statement };
}

function useQuality(shown: RefObject<VariationId>): { quality: ModelQuality; dprMax: number; markSoftware: () => void } {
  const coarse = useMediaQuery('(pointer: coarse)');
  const small = useMediaQuery('(max-width: 767px)');
  const [software, setSoftware] = useState(false);
  const lowCores = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4;
  const low = coarse || small || lowCores || software;
  // Software renderer: switch to the light meshes, but only once they are built, so the object never blinks out.
  const markSoftware = useCallback(() => {
    import('../models')
      .then((m) => m.preloadVariation(shown.current, 'low'))
      .catch(() => undefined)
      .finally(() => setSoftware(true));
  }, [shown]);
  return { quality: low ? 'low' : 'high', dprMax: small || coarse ? 1.5 : 2, markSoftware };
}

export default function Hero() {
  const rootRef = useRef<HTMLElement>(null);
  const layerARef = useRef<HTMLDivElement>(null);
  const layerBRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const onScreen = useOnScreen(rootRef);
  const pageVisible = usePageVisible();

  const [selected, setSelected] = useState<VariationId>(DEFAULT_VARIATION);
  const [shown, setShown] = useState<VariationId>(DEFAULT_VARIATION);
  const [appear, setAppear] = useState(1);
  const [analysisOn, setAnalysisOn] = useState(false);
  const [objectAvailable, setObjectAvailable] = useState(true);
  /** The default object's meshes are built (or the wait timed out): mount the scene. */
  const [objectReady, setObjectReady] = useState(false);
  /** The scene draws the cord with its object (bridge.live): the object controls work from then on. */
  const [sceneLive, setSceneLive] = useState(false);
  const [layout, setLayout] = useState<HeroLayout | null>(null);

  const bridge = useMemo(() => createBridge(reducedMotion), []); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedRef = useRef(selected);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const { quality, dprMax, markSoftware } = useQuality(shownRef);
  const amps = layout ? swingAmplitudes(layout) : null;
  const ampsRef = useRef(amps);
  ampsRef.current = amps;

  const pointer = useMemo(
    () =>
      new PointerSwing(
        bridge.swing,
        () => bridge.hit,
        () => ampsRef.current?.push ?? 0.25,
      ),
    [bridge],
  );

  useEffect(() => bridge.swing.setReducedMotion(reducedMotion), [bridge, reducedMotion]);

  // Measure the composition (CSS decides where things go) and derive the pendulum geometry.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const layerA = layerARef.current;
    if (!root || !layerA) return;
    bridge.layerB = layerBRef.current;
    setAccentVars(root, selectedRef.current);
    let last = '';
    const update = () => {
      const m = measure(root, layerA);
      if (!m) return;
      const next = computeLayout(m);
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      bridge.layout = next;
      setLayout(next);
      // Until the scene draws, the wipe is static at the current angle (and the analysis view, if on):
      // written before paint, so the first frame already shows it.
      if (!bridge.live) {
        const amount = stepAnalysis(bridge, 0, bridge.swing.reducedMotion);
        writeClip(bridge, restWipe(next, bridge.swing.pendulum.state.theta, amount));
      }
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(layerA);
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) update();
    });
    return () => {
      cancelled = true;
      ro?.disconnect();
      bridge.layerB = null;
    };
  }, [bridge]);

  // While the scene is not drawing (loading, a model still building, WebGL unavailable) the DOM draws the
  // wipe: the line at its current angle plus the analysis-view slide, so the toggle is never a dead control.
  useEffect(() => {
    if (sceneLive || !layout) return;
    let raf = 0;
    let last = -1;
    const frame = (now: number) => {
      if (bridge.live) return;
      const amount = stepAnalysis(bridge, last < 0 ? 0 : (now - last) / 1000, reducedMotion);
      last = now;
      writeClip(bridge, restWipe(layout, bridge.swing.pendulum.state.theta, amount));
      if (bridge.analysisProgress !== (bridge.analysis ? 1 : 0)) raf = window.requestAnimationFrame(frame);
    };
    frame(performance.now());
    return () => window.cancelAnimationFrame(raf);
  }, [bridge, layout, sceneLive, analysisOn, reducedMotion]);

  // Motion: intro and variation switches (anime.js). Callbacks read the latest values through a ref.
  const callbacks = useRef<MotionCallbacks>({
    shown: () => shownRef.current,
    setShown: (id) => {
      shownRef.current = id;
      setShown(id);
    },
    setAppear: (a) => setAppear(Math.round(Math.min(1, Math.max(0, a)) * 24) / 24),
    kick: () => bridge.swing.push(-1, ampsRef.current?.switchKick ?? 0.25),
    introSwing: () => bridge.swing.push(-1, ampsRef.current?.intro ?? 0.12),
  });
  const motion = useHeroMotion(rootRef, callbacks);

  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  // The tab updates at once; the model swap waits (briefly) for the incoming meshes so it never shows a blank.
  const select = useCallback(
    (id: VariationId) => {
      if (id === selectedRef.current) return;
      selectedRef.current = id;
      setSelected(id);
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (selectedRef.current === id) motion.current.switchTo(id);
      };
      const timer = window.setTimeout(go, SWITCH_WAIT_MS);
      import('../models')
        .then((m) => m.preloadVariation(id, qualityRef.current))
        .then(go, go);
    },
    [motion],
  );

  // Warm the meshes: the shown variation first, then the others when the browser is idle. The scene
  // mounts once the first is ready (or after READY_TIMEOUT_MS); either way the rig hangs its cord only
  // together with a built object (useVariationReady in the scene).
  useEffect(() => {
    let cancelled = false;
    const ready = () => {
      if (!cancelled) setObjectReady(true);
    };
    const readyTimer = window.setTimeout(ready, READY_TIMEOUT_MS);
    void import('./scene/HeroScene').catch(() => undefined);
    const models = import('../models');
    const first = shownRef.current;
    models.then((m) => m.preloadVariation(first, quality)).then(ready, ready);
    const ids = HERO_VARIATIONS.map((v) => v.id).filter((id) => id !== first);
    let i = 0;
    const idle = (fn: () => void) =>
      typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 2500 }) : window.setTimeout(fn, 400);
    const next = () => {
      if (cancelled || i >= ids.length) return;
      const id = ids[i++]!;
      models
        .then((m) => m.preloadVariation(id, quality))
        .catch(() => undefined)
        .finally(() => idle(next));
    };
    const t = window.setTimeout(() => idle(next), 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      window.clearTimeout(readyTimer);
    };
  }, [quality]);

  // ── Pointer input ──
  // Grab, drag, release and tap come from the anime.js Draggable (drag.ts), which only reports the gesture:
  // the simulation moves the object. It exists while the scene draws the object on screen in a visible
  // page, and is rebuilt for each shown variation; each cleanup ends an active grab with its momentum.
  useEffect(() => {
    const root = rootRef.current;
    const trigger = layerARef.current;
    if (!root || !trigger || !objectAvailable || !sceneLive || !onScreen || !pageVisible) return;
    const drag = createObjectDrag({
      trigger,
      pointer,
      toCanvas: (x, y) => clientToCanvas(root, bridge.layout, x, y),
      onHold: (held) => setGrab(root, held ? 'drag' : ''),
    });
    return () => drag.dispose();
  }, [bridge, pointer, objectAvailable, sceneLive, onScreen, pageVisible, shown]);

  // The hover cursor and the gentle cursor influence; while the object is held, the Draggable reports the pointer.
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const root = rootRef.current;
    if (!root || !objectAvailable || pointer.dragging) return;
    const p = clientToCanvas(root, bridge.layout, e.clientX, e.clientY);
    if (!p) return;
    pointer.move(p, e.pointerType, e.timeStamp);
    if (e.pointerType === 'mouse') {
      const over = !(e.target as Element).closest?.(INTERACTIVE) && pointer.isOver(p, e.pointerType);
      setGrab(root, over ? 'hover' : '');
    }
  };

  // ── Mirror hover and keyboard focus onto the State B twin (State B is visual only) ──
  const mirror = (e: SyntheticEvent, attr: 'data-mirror-focus' | 'data-mirror-hover', on: boolean) => {
    const target = (e.target as Element).closest?.('[data-mirror]');
    if (!target || !layerARef.current?.contains(target)) return;
    const twin = layerBRef.current?.querySelector(`[data-mirror="${target.getAttribute('data-mirror')}"]`);
    if (!twin) return;
    if (on) twin.setAttribute(attr, '');
    else twin.removeAttribute(attr);
  };
  const focusVisible = (e: SyntheticEvent) => {
    try {
      return (e.target as Element).matches(':focus-visible');
    } catch {
      return true;
    }
  };

  // ── Object controls (they act on the object only once the scene draws it) ──
  const push = () => {
    if (bridge.live) bridge.swing.push(-1, amps?.push ?? 0.25);
  };
  const nudge = (direction: -1 | 1) => {
    if (bridge.live) bridge.swing.push(direction, amps?.nudge ?? 0.08);
  };
  // Analysis view: the edge slides across the whole hero (scene frame loop, or the DOM driver above while
  // the scene is not drawing) while the object stays in its zone, fully visible; a small push keeps it
  // alive (no push under reduced motion).
  const toggleAnalysis = () => {
    const on = !analysisOn;
    setAnalysisOn(on);
    bridge.analysis = on;
    if (on && !reducedMotion) nudge(-1);
  };

  const objectLabel = metaForLabel(shown);
  const contentProps = {
    selected,
    shown,
    objectLabel,
    analysisOn,
    objectAvailable,
    objectLive: sceneLive,
    onSelect: select,
    onPush: push,
    onNudge: nudge,
    onToggleAnalysis: toggleAnalysis,
  };

  const win = layout?.window;
  const canvasStyle: CSSProperties | undefined = win ? { left: win.x, top: win.y, width: win.width, height: win.height } : undefined;

  return (
    <section
      ref={rootRef}
      id="home"
      className="mg-hero"
      aria-labelledby={TITLE_ID}
      data-variation={selected}
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        if (!pointer.dragging && rootRef.current) setGrab(rootRef.current, '');
      }}
      onFocus={(e) => mirror(e, 'data-mirror-focus', focusVisible(e))}
      onBlur={(e) => mirror(e, 'data-mirror-focus', false)}
      onPointerOver={(e) => e.pointerType === 'mouse' && mirror(e, 'data-mirror-hover', true)}
      onPointerOut={(e) => e.pointerType === 'mouse' && mirror(e, 'data-mirror-hover', false)}
    >
      <div ref={layerARef} className="mg-hero__layer mg-hero__layer--a">
        <HeroContent layer="a" {...contentProps} />
      </div>
      <div ref={layerBRef} className="mg-hero__layer mg-hero__layer--b" aria-hidden="true" inert>
        <HeroContent layer="b" {...contentProps} />
      </div>
      {layout && objectAvailable && objectReady ? (
        <div className="mg-hero__canvas" style={canvasStyle} aria-hidden="true">
          <Suspense fallback={null}>
            <HeroScene
              bridge={bridge}
              layout={layout}
              shown={shown}
              appear={appear}
              quality={quality}
              reducedMotion={reducedMotion}
              active={onScreen}
              dprMax={dprMax}
              onUnavailable={() => setObjectAvailable(false)}
              onSoftwareRenderer={markSoftware}
              onLiveChange={setSceneLive}
            />
          </Suspense>
        </div>
      ) : null}
    </section>
  );
}
