import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { KneeJoint } from '../anatomy/knee/KneeJoint';
import { KNEE_SPECIMEN_DEF } from '../anatomy/knee/kneeRig';
import { peekLayout } from '../anatomy/RigModel';
import type { RigDef } from '../anatomy/rig/rig';
import { StudioLighting } from '../materials/StudioLighting';
import { getMeshStats, useMeshCacheVersion } from '../mesh/geometryCache';
import { KNEE_SPECIMEN_META, MODEL_META, VARIATION_IDS } from '../meta';
import type { ModelQuality, RenderMode, VariationId } from '../types';
import { VariationModel, getVariationRig } from '../VariationModel';

type LabModel = 'knee' | VariationId;
type View = 'split' | 'wipe' | 'anatomy' | 'analysis';

/** Variation accents (DESIGN_SYSTEM §2.6). */
const ACCENTS: Record<LabModel, readonly [string, string]> = {
  knee: ['#F62979', '#F36B83'],
  'jump-landing': ['#FF8129', '#F7E75C'],
  squat: ['#42BFA9', '#A5E7C4'],
  running: ['#55C5E2', '#858DE4'],
  'knee-alignment': ['#F62979', '#F36B83'],
  symmetry: ['#55C5E2', '#B88CE7'],
  'fatigue-drift': ['#F2B936', '#FF8129'],
  coaching: ['#F36B83', '#F2B936'],
  passport: ['#858DE4', '#743DC1'],
};

const LABELS: Record<LabModel, string> = {
  knee: 'Knee joint specimen (hero default)',
  'jump-landing': '01 Jump & landing',
  squat: '02 Squat',
  running: '03 Running',
  'knee-alignment': '04 Knee alignment',
  symmetry: '05 Symmetry',
  'fatigue-drift': '06 Fatigue drift',
  coaching: '07 Coaching',
  passport: '08 Passport',
};

interface LabState {
  model: LabModel;
  view: View;
  clip: boolean;
  split: number;
  animClip: boolean;
  appear: number;
  animAppear: boolean;
  quality: ModelQuality;
  reducedMotion: boolean;
  yaw: number;
  stats: boolean;
}

function readState(): LabState {
  const q = new URLSearchParams(location.search);
  const model = (q.get('model') ?? 'knee') as LabModel;
  const num = (k: string, d: number) => {
    const v = Number(q.get(k));
    return q.has(k) && Number.isFinite(v) ? v : d;
  };
  return {
    model: model in ACCENTS ? model : 'knee',
    view: (['split', 'wipe', 'anatomy', 'analysis'] as const).find((v) => v === q.get('view')) ?? 'split',
    clip: q.get('clip') === '1',
    split: num('split', 0),
    animClip: q.get('animClip') === '1',
    appear: num('appear', 1),
    animAppear: q.get('animAppear') === '1',
    quality: q.get('quality') === 'low' ? 'low' : 'high',
    reducedMotion: q.get('rm') === '1',
    yaw: num('yaw', 0),
    stats: q.get('stats') !== '0',
  };
}

function writeState(s: LabState): void {
  const q = new URLSearchParams({
    model: s.model,
    view: s.view,
    clip: s.clip ? '1' : '0',
    split: String(s.split),
    animClip: s.animClip ? '1' : '0',
    appear: String(s.appear),
    animAppear: s.animAppear ? '1' : '0',
    quality: s.quality,
    rm: s.reducedMotion ? '1' : '0',
    yaw: String(s.yaw),
    stats: s.stats ? '1' : '0',
  });
  history.replaceState(null, '', `?${q.toString()}`);
}

function metaOf(model: LabModel) {
  return model === 'knee' ? KNEE_SPECIMEN_META : MODEL_META[model];
}

function rigOf(model: LabModel): RigDef<unknown> | undefined {
  return model === 'knee' ? (KNEE_SPECIMEN_DEF as RigDef<unknown>) : getVariationRig(model);
}

const FOV = 30;

/** Frames the model's height and its width at the default yaw (whichever needs more distance). */
function CameraRig({ height, width }: { height: number; width: number }) {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  useEffect(() => {
    const t = Math.tan(((FOV / 2) * Math.PI) / 180);
    const dist = Math.max((height * 0.5 * 1.22) / t, (width * 0.5 * 1.35) / (t * aspect));
    camera.position.set(0, -height * 0.5, dist);
    camera.lookAt(0, -height * 0.5, 0);
    camera.updateMatrixWorld();
  }, [camera, height, width, aspect]);
  return null;
}

/**
 * Moves the clipping plane: a plane through the camera and the vertical line x = c (z = 0), so the
 * split projects to a vertical screen line (as in the hero). Writes the line's x to `--split`.
 */
function ClipController({ planeA, planeB, split, anim, pane }: { planeA: THREE.Plane; planeB: THREE.Plane; split: number; anim: boolean; pane: RefObject<HTMLDivElement | null> }) {
  const n = useMemo(() => new THREE.Vector3(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const cam = state.camera;
    const c = anim ? 0.55 * Math.sin(state.clock.elapsedTime * 0.7) : split;
    n.set(-(cam.position.z), 0, -c).normalize();
    planeA.normal.copy(n);
    planeA.constant = -n.x * c;
    planeB.copy(planeA).negate();
    if (pane.current) {
      p.set(c, cam.position.y, 0).project(cam);
      pane.current.style.setProperty('--split', `${((p.x + 1) / 2) * state.size.width}px`);
    }
  });
  return null;
}

function StatsProbe({ out }: { out: RefObject<{ tris: number; calls: number; fps: number }> }) {
  const acc = useRef({ frames: 0, t: 0 });
  useFrame((state, delta) => {
    acc.current.frames++;
    acc.current.t += delta;
    if (acc.current.t > 0.5) {
      out.current.fps = acc.current.frames / acc.current.t;
      acc.current.frames = 0;
      acc.current.t = 0;
    }
    out.current.tris = state.gl.info.render.triangles;
    out.current.calls = state.gl.info.render.calls;
  });
  return null;
}

interface ModelProps {
  model: LabModel;
  mode: RenderMode;
  planes?: THREE.Plane[];
  s: LabState;
}

function Model({ model, mode, planes, s }: ModelProps) {
  const [accent, secondary] = ACCENTS[model];
  const common = {
    mode,
    accent,
    secondaryAccent: secondary,
    clippingPlanes: planes,
    appear: s.appear,
    quality: s.quality,
    reducedMotion: s.reducedMotion,
  };
  return model === 'knee' ? <KneeJoint {...common} /> : <VariationModel id={model} {...common} />;
}

function Viewport({ children, light, height, width, pane }: { children: ReactNode; light: RenderMode | 'split'; height: number; width: number; pane?: ReactNode }) {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ fov: FOV, near: 0.1, far: 60, position: [0, -1, 6] }}
      gl={{ localClippingEnabled: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <CameraRig height={height} width={width} />
      <StudioLighting mode={light} />
      {children}
      {pane}
    </Canvas>
  );
}

export function LabApp() {
  const [s, setS] = useState<LabState>(readState);
  const set = (patch: Partial<LabState>) => setS((prev) => ({ ...prev, ...patch }));
  useEffect(() => writeState(s), [s]);

  // Animated dissolve (lab only: drives the appear prop at ~30 fps).
  useEffect(() => {
    if (!s.animAppear) return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 33) return;
      last = t;
      setS((prev) => ({ ...prev, appear: Number((0.5 + 0.5 * Math.sin(t / 900)).toFixed(3)) }));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s.animAppear]);

  const meta = metaOf(s.model);
  const yaw = meta.defaultYaw + (s.yaw * Math.PI) / 180;
  const planes = useMemo(() => {
    const a = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    const b = a.clone().negate();
    return { a, b, listA: [a], listB: [b] };
  }, []);
  const paneRefs = { left: useRef<HTMLDivElement>(null), right: useRef<HTMLDivElement>(null), wipe: useRef<HTMLDivElement>(null) };
  const probe = useRef({ tris: 0, calls: 0, fps: 0 });
  const statsRef = useRef<HTMLDivElement>(null);
  const cacheVersion = useMeshCacheVersion();

  useEffect(() => {
    if (!s.stats) return;
    const id = setInterval(() => {
      const el = statsRef.current;
      if (!el) return;
      const def = rigOf(s.model);
      const jobs = new Set(def ? def.parts.map((p) => p.job) : []);
      const rows = getMeshStats()
        .filter((r) => jobs.has(r.id))
        .map((r) => `${r.id.padEnd(22)} ${r.quality.padEnd(4)} ${r.ms.toFixed(0).padStart(5)} ms ${String(r.triangles).padStart(7)} tris ${r.worker ? 'worker' : 'main'}`);
      const layout = def ? peekLayout(def, s.quality) : undefined;
      const lines = [
        `${LABELS[s.model]}  quality ${s.quality}  view ${s.view}`,
        `frame: ${probe.current.tris.toLocaleString('en-US')} tris, ${probe.current.calls} draw calls, ${probe.current.fps.toFixed(1)} fps (first canvas)`,
        layout
          ? `layout: height ${layout.height.toFixed(3)} (meta ${meta.height}), width ${layout.width.toFixed(3)} (meta ${meta.width})`
          : `meta: height ${meta.height}, width ${meta.width}, default yaw ${meta.defaultYaw} rad (figures module, measured in figures.test.ts)`,
        ...rows,
      ];
      el.textContent = lines.join('\n');
    }, 500);
    return () => clearInterval(id);
  }, [s.stats, s.model, s.quality, s.view, meta, cacheVersion]);

  const listA = s.clip || s.view === 'wipe' ? planes.listA : undefined;
  const listB = s.clip || s.view === 'wipe' ? planes.listB : undefined;
  const clipCtl = (pane: RefObject<HTMLDivElement | null>) =>
    s.clip || s.view === 'wipe' ? <ClipController planeA={planes.a} planeB={planes.b} split={s.split} anim={s.animClip} pane={pane} /> : null;

  return (
    <div className="lab">
      <div className="lab-bar" role="toolbar" aria-label="Model lab controls">
        <h1>Model lab</h1>
        <label>
          Model
          <select value={s.model} onChange={(e) => set({ model: e.target.value as LabModel })}>
            <option value="knee">{LABELS.knee}</option>
            {VARIATION_IDS.map((id) => (
              <option key={id} value={id}>
                {LABELS[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          View
          <select value={s.view} onChange={(e) => set({ view: e.target.value as View })}>
            <option value="split">Anatomy | Analysis</option>
            <option value="wipe">Wipe (both modes, clipped)</option>
            <option value="anatomy">Anatomy only</option>
            <option value="analysis">Analysis only</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={s.clip} onChange={(e) => set({ clip: e.target.checked })} /> Clip
        </label>
        <label>
          <input type="checkbox" checked={s.animClip} onChange={(e) => set({ animClip: e.target.checked })} /> Move plane
        </label>
        <label>
          Plane x
          <input type="range" min={-0.8} max={0.8} step={0.01} value={s.split} onChange={(e) => set({ split: Number(e.target.value) })} />
        </label>
        <label>
          Appear {s.appear.toFixed(2)}
          <input type="range" min={0} max={1} step={0.01} value={s.appear} onChange={(e) => set({ appear: Number(e.target.value), animAppear: false })} />
        </label>
        <label>
          <input type="checkbox" checked={s.animAppear} onChange={(e) => set({ animAppear: e.target.checked })} /> Animate dissolve
        </label>
        <label>
          Yaw {s.yaw}°
          <input type="range" min={-180} max={180} step={5} value={s.yaw} onChange={(e) => set({ yaw: Number(e.target.value) })} />
        </label>
        <label>
          Quality
          <select value={s.quality} onChange={(e) => set({ quality: e.target.value as ModelQuality })}>
            <option value="high">high</option>
            <option value="low">low</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={s.reducedMotion} onChange={(e) => set({ reducedMotion: e.target.checked })} /> Reduced motion
        </label>
        <label>
          <input type="checkbox" checked={s.stats} onChange={(e) => set({ stats: e.target.checked })} /> Stats
        </label>
      </div>
      <div className={`lab-stage${s.view === 'split' ? ' split' : ''}`}>
        {s.view === 'split' || s.view === 'anatomy' ? (
          <div className="lab-pane anatomy" ref={paneRefs.left}>
            <span className="lab-tag">State A · Anatomy</span>
            <Viewport light="anatomy" height={meta.height} width={meta.width} pane={<StatsProbe out={probe} />}>
              {clipCtl(paneRefs.left)}
              <group rotation-y={yaw}>
                <Model model={s.model} mode="anatomy" planes={listA} s={s} />
              </group>
            </Viewport>
          </div>
        ) : null}
        {s.view === 'split' || s.view === 'analysis' ? (
          <div className="lab-pane analysis" ref={paneRefs.right}>
            <span className="lab-tag">State B · Analysis</span>
            <Viewport light="analysis" height={meta.height} width={meta.width} pane={s.view === 'analysis' ? <StatsProbe out={probe} /> : null}>
              {clipCtl(paneRefs.right)}
              <group rotation-y={yaw}>
                <Model model={s.model} mode="analysis" planes={listB} s={s} />
              </group>
            </Viewport>
          </div>
        ) : null}
        {s.view === 'wipe' ? (
          <div className="lab-pane wipe" ref={paneRefs.wipe}>
            <span className="lab-tag">Wipe · anatomy left, analysis right</span>
            <Viewport light="split" height={meta.height} width={meta.width} pane={<StatsProbe out={probe} />}>
              {clipCtl(paneRefs.wipe)}
              <group rotation-y={yaw}>
                <Model model={s.model} mode="anatomy" planes={listA} s={s} />
                <Model model={s.model} mode="analysis" planes={listB} s={s} />
              </group>
            </Viewport>
          </div>
        ) : null}
        {s.stats ? <div className="lab-stats" ref={statsRef} aria-live="off" /> : null}
      </div>
    </div>
  );
}
